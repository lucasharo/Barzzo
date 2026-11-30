import { createClient } from '@supabase/supabase-js';
import { aplicarCors, exigirGestorDaBarbearia } from './_seguranca.js';
import { listarCartoesMercadoPago } from './_mercado-pago-cartoes.js';
import { criarTokenDeCartaoSalvo, requisitarMercadoPago } from './_mercado-pago.js';

export default async function handler(req, res) {
  if (aplicarCors(req, res)) return;
  if (req.method !== 'POST') return res.status(405).json({ error: 'Método não permitido' });

  try {
    const { barbearia_id: barbeariaId, card_id: cardId } = req.body || {};
    if (!barbeariaId || !cardId) return res.status(400).json({ error: 'barbearia_id e card_id são obrigatórios' });

    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL;
    const supabaseSecretKey = process.env.SUPABASE_CHAVE_SECRETA || process.env.SUPABASE_SERVICE_ROLE_KEY;
    const mpAccessToken = process.env.MERCADO_PAGO_ACCESS_TOKEN;
    if (!supabaseUrl || !supabaseSecretKey || !mpAccessToken) return res.status(500).json({ error: 'Configuração de ambiente incompleta' });

    const supabase = createClient(supabaseUrl, supabaseSecretKey);
    if (!await exigirGestorDaBarbearia(req, res, supabase, barbeariaId)) return;
    const { data: barbearia, error: errorBarbearia } = await supabase.from('barbearias')
      .select('mercado_pago_customer_id, mercado_pago_card_id')
      .eq('id', barbeariaId).single();
    if (errorBarbearia || !barbearia) return res.status(404).json({ error: 'Barbearia não encontrada' });
    if (!barbearia.mercado_pago_customer_id) return res.status(404).json({ error: 'Não há cartões válidos salvos.' });

    const cardsUrl = `https://api.mercadopago.com/v1/customers/${encodeURIComponent(barbearia.mercado_pago_customer_id)}/cards`;
    const cards = await listarCartoesMercadoPago(barbearia.mercado_pago_customer_id, mpAccessToken);
    const card = cards.find((item) => String(item.id) === String(cardId));
    if (!card) {
      return res.status(404).json({ error: 'Esse cartão não está mais salvo no Mercado Pago.' });
    }

    const eraPrincipal = String(barbearia.mercado_pago_card_id) === String(cardId);
    const proximo = eraPrincipal ? cards.find((item) => String(item.id) !== String(cardId)) : null;
    const { data: assinatura } = eraPrincipal ? await supabase.from('assinaturas')
      .select('id, mercado_pago_subscription_id').eq('barbearia_id', barbeariaId).eq('status', 'ativa')
      .order('criado_em', { ascending: false }).limit(1).maybeSingle() : { data: null };

    if (eraPrincipal && assinatura?.mercado_pago_subscription_id) {
      if (proximo) {
        const token = await criarTokenDeCartaoSalvo(mpAccessToken, String(proximo.id));
        if (!token.ok || !token.dados?.id) return res.status(502).json({ error: 'Não foi possível transferir a renovação para outro cartão.' });
        const atualizacao = await requisitarMercadoPago(`/preapproval/${encodeURIComponent(assinatura.mercado_pago_subscription_id)}`, mpAccessToken, {
          method: 'PUT', body: JSON.stringify({ card_token_id: token.dados.id }),
        });
        if (!atualizacao.ok) return res.status(502).json({ error: 'O Mercado Pago não conseguiu trocar o cartão da renovação.' });
      } else {
        const cancelamento = await requisitarMercadoPago(`/preapproval/${encodeURIComponent(assinatura.mercado_pago_subscription_id)}`, mpAccessToken, {
          method: 'PUT', body: JSON.stringify({ status: 'canceled' }),
        });
        if (!cancelamento.ok) return res.status(502).json({ error: 'Não foi possível cancelar a renovação antes de excluir o cartão.' });
      }
    }

    const response = await fetch(`${cardsUrl}/${encodeURIComponent(cardId)}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${mpAccessToken}` },
    });
    if (!response.ok) {
      const details = await response.json().catch(() => ({}));
      return res.status(502).json({ error: details.message || 'O Mercado Pago não conseguiu excluir o cartão.' });
    }

    if (eraPrincipal) {
      // O cartão já foi excluído externamente. Em falha ao listar, desativa o ponteiro para evitar cobranças inválidas.
      let restantes = [];
      try {
        restantes = await listarCartoesMercadoPago(barbearia.mercado_pago_customer_id, mpAccessToken);
      } catch {
        const { error } = await supabase.from('barbearias').update({
          mercado_pago_card_id: null,
          mercado_pago_card_last_four: null,
          mercado_pago_card_brand: null,
          recorrencia_ativa: false,
          atualizado_em: new Date().toISOString(),
        }).eq('id', barbeariaId);
        if (error) return res.status(500).json({ error: 'Cartão excluído, mas não foi possível atualizar a renovação. Entre em contato com o suporte.' });
        return res.status(200).json({ sucesso: true, recorrencia_ativa: false, aviso: 'Cadastre ou selecione um cartão para reativar as renovações.' });
      }

      const proximoRestante = restantes[0];
      const { error } = await supabase.from('barbearias').update({
        mercado_pago_card_id: proximoRestante ? String(proximoRestante.id) : null,
        mercado_pago_card_last_four: proximoRestante?.last_four_digits || null,
        mercado_pago_card_brand: proximoRestante?.payment_method?.id || proximoRestante?.payment_method?.name || null,
        recorrencia_ativa: Boolean(proximoRestante && assinatura?.mercado_pago_subscription_id),
        atualizado_em: new Date().toISOString(),
      }).eq('id', barbeariaId);
      if (error) return res.status(500).json({ error: 'Cartão excluído, mas não foi possível atualizar o cartão principal.' });
    }

    return res.status(200).json({ sucesso: true });
  } catch (error) {
    return res.status(502).json({ error: error.message || 'Erro ao remover cartão salvo.' });
  }
}

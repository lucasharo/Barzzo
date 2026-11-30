import { createClient } from '@supabase/supabase-js';
import { aplicarCors, exigirGestorDaBarbearia } from './_seguranca.js';
import { listarCartoesMercadoPago } from './_mercado-pago-cartoes.js';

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
    if (!cards.some((item) => String(item.id) === String(cardId))) {
      return res.status(404).json({ error: 'Esse cartão não está mais salvo no Mercado Pago.' });
    }

    const response = await fetch(`${cardsUrl}/${encodeURIComponent(cardId)}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${mpAccessToken}` },
    });
    if (!response.ok) {
      const details = await response.json().catch(() => ({}));
      return res.status(502).json({ error: details.message || 'O Mercado Pago não conseguiu excluir o cartão.' });
    }

    const eraPrincipal = String(barbearia.mercado_pago_card_id) === String(cardId);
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

      const proximo = restantes[0];
      const { error } = await supabase.from('barbearias').update({
        mercado_pago_card_id: proximo ? String(proximo.id) : null,
        mercado_pago_card_last_four: proximo?.last_four_digits || null,
        mercado_pago_card_brand: proximo?.payment_method?.id || proximo?.payment_method?.name || null,
        recorrencia_ativa: Boolean(proximo),
        atualizado_em: new Date().toISOString(),
      }).eq('id', barbeariaId);
      if (error) return res.status(500).json({ error: 'Cartão excluído, mas não foi possível atualizar o cartão principal.' });
    }

    return res.status(200).json({ sucesso: true });
  } catch (error) {
    return res.status(502).json({ error: error.message || 'Erro ao remover cartão salvo.' });
  }
}

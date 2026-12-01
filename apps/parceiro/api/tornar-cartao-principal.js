import { createClient } from '@supabase/supabase-js';
import { aplicarCors, exigirGestorDaBarbearia } from './_seguranca.js';
import { criarTokenDeCartaoSalvo, requisitarMercadoPago } from './_mercado-pago.js';
import { listarCartoesMercadoPago } from './_mercado-pago-cartoes.js';

export default async function handler(req, res) {
  if (aplicarCors(req, res)) return;
  if (req.method !== 'POST') return res.status(405).json({ error: 'Método não permitido' });

  try {
    const { barbearia_id: barbeariaId, card_id: cardId } = req.body || {};
    if (!barbeariaId || !cardId) return res.status(400).json({ error: 'barbearia_id e card_id são obrigatórios.' });
    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL;
    const serviceKey = process.env.SUPABASE_CHAVE_SECRETA || process.env.SUPABASE_SERVICE_ROLE_KEY;
    const accessToken = process.env.MERCADO_PAGO_ACCESS_TOKEN;
    if (!supabaseUrl || !serviceKey || !accessToken) return res.status(500).json({ error: 'Configuração de ambiente incompleta.' });

    const supabase = createClient(supabaseUrl, serviceKey);
    if (!await exigirGestorDaBarbearia(req, res, supabase, barbeariaId)) return;
    const { data: barbearia, error: barberError } = await supabase.from('barbearias')
      .select('mercado_pago_customer_id').eq('id', barbeariaId).single();
    if (barberError || !barbearia?.mercado_pago_customer_id) return res.status(404).json({ error: 'Não há cartões válidos salvos.' });

    const cards = await listarCartoesMercadoPago(barbearia.mercado_pago_customer_id, accessToken);
    const card = cards.find((item) => String(item.id) === String(cardId));
    if (!card) return res.status(404).json({ error: 'Esse cartão não está mais salvo no Mercado Pago.' });

    const { data: assinatura, error: subscriptionError } = await supabase.from('assinaturas')
      .select('id, mercado_pago_subscription_id').eq('barbearia_id', barbeariaId).in('status', ['ativa', 'agendada'])
      .is('data_cancelamento', null)
      .order('criado_em', { ascending: false }).limit(1).maybeSingle();
    if (subscriptionError) throw subscriptionError;

    if (assinatura?.mercado_pago_subscription_id) {
      const token = await criarTokenDeCartaoSalvo(accessToken, String(card.id));
      if (!token.ok || !token.dados?.id) return res.status(502).json({ error: 'Não foi possível preparar o cartão para a renovação.' });
      const updated = await requisitarMercadoPago(`/preapproval/${encodeURIComponent(assinatura.mercado_pago_subscription_id)}`, accessToken, {
        method: 'PUT', body: JSON.stringify({ card_token_id: token.dados.id }),
      });
      if (!updated.ok) return res.status(502).json({ error: 'O Mercado Pago não conseguiu atualizar o cartão da assinatura.' });
    }

    const { error } = await supabase.from('barbearias').update({
      mercado_pago_card_id: String(card.id),
      mercado_pago_card_last_four: card.last_four_digits || null,
      mercado_pago_card_brand: card.payment_method?.id || card.payment_method?.name || 'Cartão',
      recorrencia_ativa: Boolean(assinatura?.mercado_pago_subscription_id),
      atualizado_em: new Date().toISOString(),
    }).eq('id', barbeariaId);
    if (error) throw error;
    return res.status(200).json({ sucesso: true });
  } catch (error) {
    console.error('[Mercado Pago] Falha ao trocar cartão principal:', error?.message || 'Erro inesperado');
    return res.status(502).json({ error: 'Não foi possível definir o cartão principal da assinatura.' });
  }
}

import { createClient } from '@supabase/supabase-js';
import { aplicarCors, exigirGestorDaBarbearia } from '../_seguranca.js';
import { requisitarMercadoPago } from '../_mercado-pago.js';

// GET /api/subscriptions/:id confere no Mercado Pago o estado de uma assinatura já vinculada.
export default async function handler(req, res) {
  if (aplicarCors(req, res)) return;
  if (req.method !== 'GET') return res.status(405).json({ error: 'Método não permitido.' });

  const barbeariaId = req.query.barbearia_id;
  const subscriptionId = req.query.id;
  if (!barbeariaId || !subscriptionId) return res.status(400).json({ error: 'Assinatura e barbearia são obrigatórias.' });

  const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_CHAVE_SECRETA);
  if (!await exigirGestorDaBarbearia(req, res, supabase, barbeariaId)) return;

  const { data: assinatura, error } = await supabase.from('assinaturas')
    .select('id, mercado_pago_subscription_id, status, data_fim')
    .eq('barbearia_id', barbeariaId).eq('mercado_pago_subscription_id', subscriptionId).maybeSingle();
  if (error) return res.status(500).json({ error: 'Não foi possível verificar a assinatura.' });
  if (!assinatura) return res.status(404).json({ error: 'Assinatura não encontrada.' });

  const resultado = await requisitarMercadoPago(`/preapproval/${encodeURIComponent(subscriptionId)}`, process.env.MERCADO_PAGO_ACCESS_TOKEN);
  if (!resultado.ok) return res.status(502).json({ error: 'O Mercado Pago não confirmou o estado da assinatura.' });
  return res.status(200).json({
    assinatura_id: assinatura.id,
    status: resultado.dados.status,
    status_local: assinatura.status,
    data_fim: assinatura.data_fim,
  });
}

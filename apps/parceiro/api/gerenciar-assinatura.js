import { createClient } from '@supabase/supabase-js';
import { aplicarCors, exigirGestorDaBarbearia } from './_seguranca.js';
import { requisitarMercadoPago } from './_mercado-pago.js';

const STATUS_POR_ACAO = { pause: 'paused', reactivate: 'authorized', cancel: 'canceled' };

export default async function handler(req, res) {
  if (aplicarCors(req, res)) return;
  if (req.method !== 'POST') return res.status(405).json({ error: 'Método não permitido.' });
  const { barbearia_id, action } = req.body || {};
  const statusDestino = STATUS_POR_ACAO[action];
  if (!barbearia_id || !statusDestino) return res.status(400).json({ error: 'Ação de assinatura inválida.' });

  try {
    const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_CHAVE_SECRETA);
    if (!await exigirGestorDaBarbearia(req, res, supabase, barbearia_id)) return;
    const { data: assinatura, error } = await supabase.from('assinaturas')
      .select('id, mercado_pago_subscription_id, status, data_fim')
      .eq('barbearia_id', barbearia_id).eq('status', 'ativa')
      .order('criado_em', { ascending: false }).limit(1).maybeSingle();
    if (error) throw error;
    if (!assinatura?.mercado_pago_subscription_id) return res.status(404).json({ error: 'Assinatura recorrente não encontrada.' });

    const resultado = await requisitarMercadoPago(
      `/preapproval/${encodeURIComponent(assinatura.mercado_pago_subscription_id)}`,
      process.env.MERCADO_PAGO_ACCESS_TOKEN,
      { method: 'PUT', body: JSON.stringify({ status: statusDestino }) },
    );
    if (!resultado.ok || resultado.dados.status !== statusDestino) {
      return res.status(502).json({ error: 'O Mercado Pago não confirmou a alteração da assinatura.' });
    }

    const cancelando = action === 'cancel';
    const { error: erroLocal } = await supabase.from('barbearias').update({
      recorrencia_ativa: action === 'reactivate',
      atualizado_em: new Date().toISOString(),
    }).eq('id', barbearia_id);
    if (erroLocal) throw erroLocal;
    await supabase.from('assinaturas').update({
      ...(cancelando ? { data_cancelamento: new Date().toISOString() } : {}),
      atualizado_em: new Date().toISOString(),
    }).eq('id', assinatura.id);

    return res.status(200).json({ sucesso: true, status: statusDestino, data_fim: assinatura.data_fim });
  } catch (error) {
    console.error('[Assinatura] Falha na alteração do ciclo:', error?.message || 'Erro inesperado');
    return res.status(500).json({ error: 'Não foi possível atualizar a assinatura.' });
  }
}

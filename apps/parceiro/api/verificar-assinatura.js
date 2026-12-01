import { createClient } from '@supabase/supabase-js';
import { aplicarCors, exigirGestorDaBarbearia } from './_seguranca.js';
import { conciliarAssinatura } from './_conciliacao.js';
import { obterEmailPagadorMercadoPago } from './_mercado-pago.js';

export default async function handler(req, res) {
  if (aplicarCors(req, res)) return;
  if (req.method !== 'GET' && req.method !== 'POST') return res.status(405).json({ error: 'Método não permitido' });

  try {
    const barbeariaId = req.query.barbearia_id || req.body?.barbearia_id;
    if (!barbeariaId) return res.status(400).json({ error: 'barbearia_id é obrigatório.' });
    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const serviceKey = process.env.SUPABASE_CHAVE_SECRETA;
    if (!supabaseUrl || !serviceKey) return res.status(500).json({ error: 'Configuração do Supabase ausente.' });

    const supabase = createClient(supabaseUrl, serviceKey);
    if (!await exigirGestorDaBarbearia(req, res, supabase, barbeariaId)) return;
    const { data: emAndamento } = await supabase.from('assinaturas')
      .select('mercado_pago_subscription_id')
      .eq('barbearia_id', barbeariaId).in('status', ['pendente', 'agendada']).maybeSingle();
    if (emAndamento?.mercado_pago_subscription_id) {
      await conciliarAssinatura(emAndamento.mercado_pago_subscription_id);
    }
    const { data: barbearia } = await supabase.from('barbearias').select('email').eq('id', barbeariaId).maybeSingle();
    const { data: assinatura, error } = await supabase.from('assinaturas')
      .select('id, plano_id, ciclo, status, data_fim')
      .eq('barbearia_id', barbeariaId).order('criado_em', { ascending: false }).limit(1).maybeSingle();
    if (error) throw error;
    return res.status(200).json({
      ativada: assinatura?.status === 'ativa',
      status: assinatura?.status || 'pendente',
      plano_id: assinatura?.plano_id || null,
      ciclo: assinatura?.ciclo || null,
      data_fim: assinatura?.data_fim || null,
      email_pagador: obterEmailPagadorMercadoPago(barbearia?.email, barbeariaId),
    });
  } catch (error) {
    console.error('[Assinatura] Falha ao consultar estado local:', error?.message || 'Erro inesperado');
    return res.status(500).json({ error: 'Não foi possível verificar a assinatura.' });
  }
}

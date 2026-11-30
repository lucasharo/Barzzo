import { createClient } from '@supabase/supabase-js';
import { criarTokenDeCartaoSalvo, extrairReferenciasDaRede, payloadPontoDeInteracao, requisitarMercadoPago } from '../_mercado-pago.js';
import { exigirSegredoDeCron } from '../_seguranca.js';

export default async function handler(req, res) {
  if (req.method !== 'GET' && req.method !== 'POST') {
    return res.status(405).json({ error: 'Método não permitido' });
  }
  if (!exigirSegredoDeCron(req, res)) return;

  try {
    const mpAccessToken = process.env.MERCADO_PAGO_ACCESS_TOKEN;
    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const supabaseSecretKey = process.env.SUPABASE_CHAVE_SECRETA;
    if (!mpAccessToken || !supabaseUrl || !supabaseSecretKey) {
      return res.status(500).json({ error: 'Configuração de ambiente incompleta' });
    }

    const supabase = createClient(supabaseUrl, supabaseSecretKey);
    const { data: barbearias, error: erroBarbearias } = await supabase
      .from('barbearias')
      .select('id, nome, email, mercado_pago_customer_id, mercado_pago_card_id, mercado_pago_card_brand')
      .eq('recorrencia_ativa', true)
      .not('mercado_pago_customer_id', 'is', null)
      .not('mercado_pago_card_id', 'is', null);
    if (erroBarbearias) throw erroBarbearias;

    const resultados = [];
    const agora = new Date();
    for (const barbearia of barbearias || []) {
      const { data: assinatura, error: erroAssinatura } = await supabase
        .from('assinaturas')
        .select('id, plano_id, ciclo, status, data_fim, valor, mercado_pago_subscription_id, mercado_pago_referencia_id, mercado_pago_network_transaction_id, mercado_pago_network_transaction_link_id, mercado_pago_subscription_sequence, planos(preco_mensal, preco_semestral, nome)')
        .eq('barbearia_id', barbearia.id)
        .order('criado_em', { ascending: false })
        .limit(1)
        .maybeSingle();
      if (erroAssinatura) throw erroAssinatura;
      if (!assinatura || assinatura.status !== 'ativa') continue;

      const dataFim = new Date(assinatura.data_fim);
      const horasAteVencer = (dataFim.getTime() - agora.getTime()) / 3600000;
      if (!Number.isFinite(horasAteVencer) || horasAteVencer > 24) continue;

      const ciclo = assinatura.ciclo || 'mensal';
      const valorCobrar = Number(assinatura.valor) > 0
        ? Number(assinatura.valor)
        : Number(ciclo === 'semestral' ? assinatura.planos?.preco_semestral : assinatura.planos?.preco_mensal);
      if (!Number.isFinite(valorCobrar) || valorCobrar <= 0) {
        resultados.push({ barbearia_id: barbearia.id, status: 'falha_cobranca', erro: 'Valor de renovação inválido.' });
        continue;
      }

      const tokenResult = await criarTokenDeCartaoSalvo(mpAccessToken, barbearia.mercado_pago_card_id);
      if (!tokenResult.ok || !tokenResult.dados.id) {
        resultados.push({ barbearia_id: barbearia.id, status: 'falha_cobranca', erro: 'Não foi possível gerar o token do cartão salvo.' });
        continue;
      }

      const subscriptionId = assinatura.mercado_pago_subscription_id || assinatura.id;
      const sequenciaAnterior = Number(assinatura.mercado_pago_subscription_sequence) || 0;
      const sequencia = sequenciaAnterior > 0 ? sequenciaAnterior + 1 : 1;
      const payment = await requisitarMercadoPago('/v1/payments', mpAccessToken, {
        method: 'POST',
        headers: {
          'X-Idempotency-Key': `BARZZO_RENEWAL_${subscriptionId}_${sequencia}`,
          'X-Expand-Response-Nodes': 'gateway.reference',
        },
        body: JSON.stringify({
          transaction_amount: valorCobrar,
          description: `Renovação Barzzo - ${assinatura.planos?.nome || 'Plano'} (${ciclo})`,
          payment_method_id: barbearia.mercado_pago_card_brand || tokenResult.dados.payment_method_id || 'visa',
          installments: 1,
          token: tokenResult.dados.id,
          payer: { type: 'customer', id: barbearia.mercado_pago_customer_id, email: barbearia.email },
          point_of_interaction: payloadPontoDeInteracao({
            assinaturaId: subscriptionId,
            sequencia,
            referenciaId: assinatura.mercado_pago_referencia_id,
            networkTransactionId: assinatura.mercado_pago_network_transaction_id,
            networkTransactionLinkId: assinatura.mercado_pago_network_transaction_link_id,
          }),
          external_reference: JSON.stringify({
            barbearia_id: barbearia.id,
            plano_id: assinatura.plano_id,
            ciclo,
            valor: valorCobrar,
            assinatura_id: subscriptionId,
            sequencia,
          }),
        }),
      });

      if (!payment.ok || payment.dados.status !== 'approved' || !payment.dados.id) {
        resultados.push({
          barbearia_id: barbearia.id,
          status: 'falha_cobranca',
          erro: payment.dados.status_detail || payment.dados.message || 'Pagamento não aprovado.',
        });
        continue;
      }

      const refs = extrairReferenciasDaRede(payment.dados);
      const { error: erroConfirmacao } = await supabase.rpc('processar_confirmacao_pagamento_assinatura', {
        p_barbearia_id: barbearia.id,
        p_plano_id: assinatura.plano_id,
        p_ciclo: ciclo,
        p_valor: valorCobrar,
        p_mp_payment_id: String(payment.dados.id),
        p_mp_subscription_id: subscriptionId,
        p_mp_referencia_id: refs.mercado_pago_referencia_id,
        p_mp_network_transaction_id: refs.mercado_pago_network_transaction_id,
        p_mp_network_transaction_link_id: refs.mercado_pago_network_transaction_link_id,
        p_mp_subscription_sequence: sequencia,
      });
      if (erroConfirmacao) {
        resultados.push({ barbearia_id: barbearia.id, status: 'pagamento_aprovado_pendente_registro', payment_id: payment.dados.id });
        continue;
      }

      resultados.push({ barbearia_id: barbearia.id, status: 'renovada', payment_id: payment.dados.id });
    }

    return res.status(200).json({ sucesso: true, total_processado: resultados.length, resultados });
  } catch (err) {
    console.error('[Cron renovação Mercado Pago]', err?.message || 'Erro inesperado');
    return res.status(500).json({ error: 'Erro ao processar renovações automáticas.' });
  }
}

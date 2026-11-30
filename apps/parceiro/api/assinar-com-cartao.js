import { randomUUID } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import {
  criarTokenDeCartaoSalvo,
  extrairReferenciasDaRede,
  obterEmailPagadorMercadoPago,
  obterOuCriarClienteMercadoPago,
  payloadPontoDeInteracao,
  requisitarMercadoPago,
} from './_mercado-pago.js';
import { aplicarCors, exigirGestorDaBarbearia, obterUrlWebhookMercadoPago } from './_seguranca.js';

const erroPagamentoMP = 'O Mercado Pago não confirmou o pagamento. A assinatura não foi ativada.';

export default async function handler(req, res) {
  if (aplicarCors(req, res)) return;
  if (req.method !== 'POST') return res.status(405).json({ error: 'Método não permitido' });

  try {
    const {
      barbearia_id,
      plano_id,
      ciclo = 'mensal',
      card_token,
      usar_cartao_salvo = false,
      email,
      last_four,
      brand,
    } = req.body || {};

    if (!barbearia_id || !plano_id) {
      return res.status(400).json({ error: 'barbearia_id e plano_id são obrigatórios' });
    }
    if (!['mensal', 'semestral'].includes(ciclo)) {
      return res.status(400).json({ error: 'Ciclo de assinatura inválido.' });
    }

    const mpAccessToken = process.env.MERCADO_PAGO_ACCESS_TOKEN;
    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const supabaseSecretKey = process.env.SUPABASE_CHAVE_SECRETA;
    if (!mpAccessToken || !supabaseUrl || !supabaseSecretKey) {
      return res.status(500).json({ error: 'Configuração de ambiente incompleta' });
    }

    const supabase = createClient(supabaseUrl, supabaseSecretKey);
    const usuario = await exigirGestorDaBarbearia(req, res, supabase, barbearia_id);
    if (!usuario) return;

    const { data: barbearia, error: errBarb } = await supabase
      .from('barbearias')
      .select('id, nome, email, mercado_pago_customer_id, mercado_pago_card_id, mercado_pago_card_brand, mercado_pago_card_last_four')
      .eq('id', barbearia_id)
      .single();
    if (errBarb || !barbearia) return res.status(404).json({ error: 'Barbearia não encontrada' });

    const { data: novoPlano, error: errPlano } = await supabase
      .from('planos')
      .select('*')
      .eq('id', plano_id)
      .single();
    if (errPlano || !novoPlano) return res.status(404).json({ error: 'Plano não encontrado' });

    const { data: assAtiva } = await supabase
      .from('assinaturas')
      .select('*, planos(*)')
      .eq('barbearia_id', barbearia_id)
      .eq('status', 'ativa')
      .order('criado_em', { ascending: false })
      .limit(1)
      .maybeSingle();

    const precoCheioNovoPlano = ciclo === 'semestral'
      ? Number(novoPlano.preco_semestral)
      : Number(novoPlano.preco_mensal);
    let creditoRestante = 0;
    if (assAtiva && new Date(assAtiva.data_fim) > new Date()) {
      const diasTotais = assAtiva.ciclo === 'semestral' ? 180 : 30;
      const diasRestantes = Math.max(0, Math.ceil((new Date(assAtiva.data_fim).getTime() - Date.now()) / 86400000));
      const valorDiario = Number(assAtiva.valor) / diasTotais;
      creditoRestante = Math.min(Number(assAtiva.valor), Math.max(0, Number((valorDiario * diasRestantes).toFixed(2))));
    }
    const valorACobrar = Math.max(0, Number((precoCheioNovoPlano - creditoRestante).toFixed(2)));
    const emailPagador = obterEmailPagadorMercadoPago(barbearia.email || email || 'contato@barzzo.com.br', barbearia_id);
    const assinaturaId = randomUUID();
    let customerId = barbearia.mercado_pago_customer_id;
    let cardId = barbearia.mercado_pago_card_id;
    let finalLastFour = last_four || barbearia.mercado_pago_card_last_four;
    let finalBrand = brand || barbearia.mercado_pago_card_brand;
    let tokenPagamento;
    let paymentId = null;
    let referenciasIniciais = {};

    if (valorACobrar > 0 && usar_cartao_salvo && (!customerId || !cardId)) {
      return res.status(400).json({ error: 'Não há um cartão principal válido para esta cobrança.' });
    }
    if (valorACobrar > 0 && !usar_cartao_salvo && !card_token) {
      return res.status(400).json({ error: 'Dados do cartão de crédito não fornecidos.' });
    }

    if (valorACobrar > 0 || card_token || (usar_cartao_salvo && customerId && cardId)) {
      if (!customerId) {
        const cliente = await obterOuCriarClienteMercadoPago(mpAccessToken, emailPagador);
        if (!cliente.ok) {
          return res.status(502).json({ error: 'Não foi possível criar o cadastro seguro no Mercado Pago.' });
        }
        customerId = cliente.id;
      }

      if (usar_cartao_salvo && customerId && cardId) {
        const tokenValidacao = await criarTokenDeCartaoSalvo(mpAccessToken, cardId);
        if (!tokenValidacao.ok || !tokenValidacao.dados.id) {
          return res.status(502).json({ error: 'Não foi possível validar o cartão principal para renovação automática.' });
        }
        const validacao = await requisitarMercadoPago('/v1/payments', mpAccessToken, {
          method: 'POST',
          headers: {
            'X-Idempotency-Key': `BARZZO_CARD_VALIDATION_${assinaturaId}`,
            'X-Card-Validation': 'card_validation',
            'X-Expand-Response-Nodes': 'gateway.reference',
          },
          body: JSON.stringify({
            transaction_amount: 0,
            token: tokenValidacao.dados.id,
            payment_method_id: barbearia.mercado_pago_card_brand || tokenValidacao.dados.payment_method_id || 'visa',
            payer: { type: 'customer', id: customerId },
            point_of_interaction: {
              type: 'CREDENTIAL_ON_FILE',
              sub_type: 'recurring',
              transaction_data: {
                first_transaction: true,
                storage: 'store',
                transaction_initiator: 'customer',
                subscription_id: assinaturaId,
              },
            },
          }),
        });
        if (!validacao.ok || validacao.dados.status !== 'approved') {
          return res.status(502).json({ error: 'O Mercado Pago não validou o cartão para renovação automática.' });
        }
        referenciasIniciais = extrairReferenciasDaRede(validacao.dados);
      }

      if (!usar_cartao_salvo && card_token) {
        const validacao = await requisitarMercadoPago('/v1/payments', mpAccessToken, {
          method: 'POST',
          headers: {
            'X-Idempotency-Key': `BARZZO_CARD_VALIDATION_${assinaturaId}`,
            'X-Card-Validation': 'card_validation',
            'X-Expand-Response-Nodes': 'gateway.reference',
          },
          body: JSON.stringify({
            transaction_amount: 0,
            token: card_token,
            payment_method_id: finalBrand || 'visa',
            payer: { type: 'customer', id: customerId },
            point_of_interaction: {
              type: 'CREDENTIAL_ON_FILE',
              sub_type: 'recurring',
              transaction_data: {
                first_transaction: true,
                storage: 'store',
                transaction_initiator: 'customer',
                subscription_id: assinaturaId,
              },
            },
          }),
        });
        if (!validacao.ok || validacao.dados.status !== 'approved') {
          return res.status(502).json({ error: 'O Mercado Pago não validou o cartão para renovação automática.' });
        }

        const novoCartao = await requisitarMercadoPago(`/v1/customers/${encodeURIComponent(customerId)}/cards`, mpAccessToken, {
          method: 'POST',
          body: JSON.stringify({ token: card_token }),
        });
        if (!novoCartao.ok || !novoCartao.dados.id) {
          return res.status(502).json({ error: 'O Mercado Pago validou o cartão, mas não conseguiu salvá-lo para renovação.' });
        }
        cardId = String(novoCartao.dados.id);
        finalLastFour = novoCartao.dados.last_four_digits || finalLastFour;
        finalBrand = novoCartao.dados.payment_method?.id || finalBrand;
        referenciasIniciais = extrairReferenciasDaRede(validacao.dados);
      }

      if (valorACobrar > 0) {
        const tokenResult = await criarTokenDeCartaoSalvo(mpAccessToken, cardId);
        if (!tokenResult.ok || !tokenResult.dados.id) {
          return res.status(502).json({ error: 'Não foi possível gerar um token de pagamento para o cartão salvo.' });
        }
        tokenPagamento = tokenResult.dados.id;
        finalBrand = tokenResult.dados.payment_method_id || finalBrand;

        const poi = payloadPontoDeInteracao({
          assinaturaId,
          sequencia: 1,
          referenciaId: referenciasIniciais.mercado_pago_referencia_id,
          networkTransactionId: referenciasIniciais.mercado_pago_network_transaction_id,
          networkTransactionLinkId: referenciasIniciais.mercado_pago_network_transaction_link_id,
        });
        const pagamento = await requisitarMercadoPago('/v1/payments', mpAccessToken, {
          method: 'POST',
          headers: {
            'X-Idempotency-Key': `BARZZO_SUBSCRIPTION_${assinaturaId}`,
            'X-Expand-Response-Nodes': 'gateway.reference',
          },
          body: JSON.stringify({
            transaction_amount: valorACobrar,
            description: `Barzzo Assinatura - ${novoPlano.nome} (${ciclo === 'semestral' ? 'Semestral' : 'Mensal'})`,
            installments: 1,
            token: tokenPagamento,
            payment_method_id: finalBrand || 'visa',
            payer: { type: 'customer', id: customerId, email: emailPagador },
            point_of_interaction: poi,
            external_reference: JSON.stringify({ barbearia_id, plano_id, ciclo, assinatura_id: assinaturaId }),
            notification_url: obterUrlWebhookMercadoPago(),
          }),
        });

        if (!pagamento.ok || pagamento.dados.status !== 'approved' || !pagamento.dados.id) {
          return res.status(502).json({ error: erroPagamentoMP });
        }
        referenciasIniciais = extrairReferenciasDaRede(pagamento.dados);
        paymentId = String(pagamento.dados.id);
      }
    }

    const dataInicio = new Date();
    const duracaoDias = ciclo === 'semestral' ? 180 : 30;
    const dataFim = new Date(dataInicio.getTime() + duracaoDias * 86400000);

    if (assAtiva) {
      const { error: erroEncerramento } = await supabase
        .from('assinaturas')
        .update({ status: 'cancelada', data_cancelamento: dataInicio.toISOString(), atualizado_em: dataInicio.toISOString() })
        .eq('id', assAtiva.id);
      if (erroEncerramento) throw new Error('Não foi possível atualizar a assinatura anterior.');
    }

    const { data: novaAssinatura, error: erroNovaAssinatura } = await supabase
      .from('assinaturas')
      .insert({
        id: assinaturaId,
        barbearia_id,
        plano_id,
        ciclo,
        status: 'ativa',
        data_inicio: dataInicio.toISOString(),
        data_fim: dataFim.toISOString(),
        valor: precoCheioNovoPlano,
        mercado_pago_payment_id: paymentId,
        mercado_pago_subscription_id: assinaturaId,
        mercado_pago_referencia_id: referenciasIniciais.mercado_pago_referencia_id || null,
        mercado_pago_network_transaction_id: referenciasIniciais.mercado_pago_network_transaction_id || null,
        mercado_pago_network_transaction_link_id: referenciasIniciais.mercado_pago_network_transaction_link_id || null,
        mercado_pago_subscription_sequence: valorACobrar > 0 ? 1 : 0,
        criado_em: dataInicio.toISOString(),
        atualizado_em: dataInicio.toISOString(),
      })
      .select()
      .single();
    if (erroNovaAssinatura || !novaAssinatura) throw new Error('Falha ao registrar a nova assinatura no sistema.');

    const { error: erroBarbearia } = await supabase
      .from('barbearias')
      .update({
        status_assinatura: 'ativa',
        mercado_pago_customer_id: customerId,
        mercado_pago_card_id: cardId,
        mercado_pago_card_last_four: finalLastFour,
        mercado_pago_card_brand: finalBrand,
        recorrencia_ativa: Boolean(customerId && cardId),
        atualizado_em: dataInicio.toISOString(),
      })
      .eq('id', barbearia_id);
    if (erroBarbearia) throw new Error('Falha ao atualizar os dados da assinatura da barbearia.');

    return res.status(200).json({
      sucesso: true,
      mensagem: 'Assinatura ativada com sucesso! A renovação automática está configurada.',
      assinatura: novaAssinatura,
      valor_cobrado: valorACobrar,
      credito_aplicado: creditoRestante,
      proxima_renovacao: dataFim.toISOString(),
    });
  } catch (err) {
    console.error('[Assinatura Mercado Pago]', err?.message || 'Erro inesperado');
    return res.status(500).json({ error: 'Erro ao processar a assinatura com cartão.' });
  }
}

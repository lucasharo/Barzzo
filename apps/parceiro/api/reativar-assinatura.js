import { randomUUID } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import { aplicarCors, exigirGestorDaBarbearia, obterUrlWebhookMercadoPago } from './_seguranca.js';
import {
  obterEmailPagadorMercadoPago,
  obterOuCriarClienteMercadoPago,
  requisitarMercadoPago,
  sanitizarRespostaMercadoPago,
} from './_mercado-pago.js';
import { MESES_POR_CICLO } from './_calculo-assinatura.js';
import { conciliarAssinatura } from './_conciliacao.js';
import { obterCartaoDaAssinatura } from './_cartao-assinatura.js';

// Reativa a renovação de uma assinatura cancelada que ainda está no período pago.
// Nada é cobrado agora: a nova renovação começa no fim do período atual.
export default async function handler(req, res) {
  if (aplicarCors(req, res)) return;
  if (req.method !== 'POST') return res.status(405).json({ error: 'Método não permitido' });

  try {
    const { barbearia_id, card_token, payment_method_id } = req.body || {};
    if (!barbearia_id || !card_token) return res.status(400).json({ error: 'Informe os dados do cartão.' });

    const mpAccessToken = process.env.MERCADO_PAGO_ACCESS_TOKEN;
    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const supabaseSecretKey = process.env.SUPABASE_CHAVE_SECRETA;
    if (!mpAccessToken || !supabaseUrl || !supabaseSecretKey) {
      return res.status(500).json({ error: 'Configuração do serviço de assinatura incompleta.' });
    }

    const supabase = createClient(supabaseUrl, supabaseSecretKey);
    const usuario = await exigirGestorDaBarbearia(req, res, supabase, barbearia_id);
    if (!usuario) return;

    const { data: barbearia, error: erroBarbearia } = await supabase.from('barbearias')
      .select('id, email, mercado_pago_customer_id').eq('id', barbearia_id).single();
    if (erroBarbearia || !barbearia) return res.status(404).json({ error: 'Barbearia não encontrada.' });

    const { data: atual, error: erroAtual } = await supabase.from('assinaturas')
      .select('id, plano_id, ciclo, valor, data_fim')
      .eq('barbearia_id', barbearia_id).eq('status', 'ativa')
      .not('data_cancelamento', 'is', null).gt('data_fim', new Date().toISOString())
      .order('criado_em', { ascending: false }).limit(1).maybeSingle();
    if (erroAtual) throw new Error('Não foi possível consultar a assinatura.');
    if (!atual) {
      return res.status(409).json({ error: 'Não há renovação cancelada com acesso ativo para reativar. Escolha um plano para assinar.' });
    }

    const { data: emAndamento } = await supabase.from('assinaturas')
      .select('id').eq('barbearia_id', barbearia_id).in('status', ['pendente', 'agendada']).maybeSingle();
    if (emAndamento) return res.status(409).json({ error: 'Já existe uma assinatura em andamento.' });

    const meses = MESES_POR_CICLO[atual.ciclo];
    const valor = Number(atual.valor);
    const inicio = new Date(atual.data_fim).toISOString();
    const emailPagador = obterEmailPagadorMercadoPago(barbearia.email, barbearia_id);
    if (!emailPagador) return res.status(400).json({ error: 'Não foi possível definir o e-mail do titular.' });
    const cliente = await obterOuCriarClienteMercadoPago(mpAccessToken, emailPagador);
    if (!cliente.ok || !cliente.id) return res.status(502).json({ error: 'Não foi possível preparar o cadastro seguro do cartão.' });
    const customerId = String(cliente.id);

    const novaId = randomUUID();
    const referencia = JSON.stringify({ barbearia_id, plano_id: atual.plano_id, ciclo: atual.ciclo, valor, assinatura_id: novaId });
    const base = (process.env.APP_URL || process.env.PUBLIC_APP_URL || 'https://barzzo-parceiro-dev.vercel.app').replace(/\/$/, '');
    const respostaPreapproval = await fetch('https://api.mercadopago.com/preapproval', {
      method: 'POST',
      headers: { Authorization: `Bearer ${mpAccessToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        reason: `Barzzo - renovação (${atual.ciclo === 'semestral' ? 'Semestral' : atual.ciclo === 'anual' ? 'Anual' : 'Mensal'})`,
        external_reference: referencia,
        payer_email: emailPagador,
        card_token_id: card_token,
        auto_recurring: {
          frequency: meses,
          frequency_type: 'months',
          transaction_amount: valor,
          currency_id: 'BRL',
          start_date: inicio,
        },
        back_url: `${base}/assinatura`,
        status: 'authorized',
        notification_url: obterUrlWebhookMercadoPago(),
      }),
    });
    let dados = {};
    try { dados = await respostaPreapproval.json(); } catch { dados = {}; }
    if (!respostaPreapproval.ok || !dados.id || dados.status !== 'authorized') {
      console.error('[Reativação] não autorizada', JSON.stringify({ status_http: respostaPreapproval.status, resposta: sanitizarRespostaMercadoPago(dados) }));
      return res.status(502).json({ error: 'O Mercado Pago não autorizou a renovação. Confira o cartão e tente novamente.' });
    }

    const { error: erroRegistro } = await supabase.from('assinaturas').insert({
      id: novaId,
      barbearia_id,
      plano_id: atual.plano_id,
      ciclo: atual.ciclo,
      status: 'agendada',
      forma_pagamento: 'cartao',
      data_inicio: inicio,
      data_fim: inicio,
      valor,
      valor_primeira_cobranca: valor,
      mercado_pago_subscription_id: String(dados.id),
      mercado_pago_subscription_sequence: 0,
    });
    if (erroRegistro) {
      await requisitarMercadoPago(`/preapproval/${encodeURIComponent(dados.id)}`, mpAccessToken, {
        method: 'PUT', body: JSON.stringify({ status: 'cancelled' }),
      });
      throw new Error('Não foi possível registrar a renovação.');
    }

    const cartao = await obterCartaoDaAssinatura(dados.id, customerId, mpAccessToken, dados);
    if (!cartao.cardId) {
      await requisitarMercadoPago(`/preapproval/${encodeURIComponent(dados.id)}`, mpAccessToken, {
        method: 'PUT', body: JSON.stringify({ status: 'cancelled' }),
      });
      await supabase.from('assinaturas').delete().eq('id', novaId);
      return res.status(502).json({ error: 'O Mercado Pago não retornou o cartão associado. A renovação não foi reativada.' });
    }

    const { error: erroAtualizacao } = await supabase.from('barbearias').update({
      mercado_pago_customer_id: customerId,
      mercado_pago_card_id: cartao.cardId,
      mercado_pago_card_last_four: cartao.lastFour,
      mercado_pago_card_brand: cartao.brand || payment_method_id || null,
      atualizado_em: new Date().toISOString(),
    }).eq('id', barbearia_id);
    if (erroAtualizacao) throw new Error('Falha ao registrar o cartão da renovação.');

    await conciliarAssinatura(String(dados.id));
    await supabase.from('logs_auditoria').insert({
      usuario_id: usuario.id,
      barbearia_id,
      acao: 'reativar_renovacao',
      entidade: 'assinaturas',
      entidade_id: novaId,
      dados_novos: { mercado_pago_subscription_id: String(dados.id), inicio },
    });

    return res.status(200).json({
      sucesso: true,
      renovacao_em: inicio,
      mensagem: `Renovação reativada. Nada foi cobrado agora; a próxima cobrança será em ${new Date(inicio).toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' })}.`,
    });
  } catch (error) {
    console.error('[Reativação] Falha:', error?.message || 'Erro inesperado');
    return res.status(500).json({ error: 'Não foi possível reativar a renovação.' });
  }
}

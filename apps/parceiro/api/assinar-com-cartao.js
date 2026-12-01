import { randomUUID } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import {
  ehEmailTesteLegado,
  obterEmailClienteMercadoPago,
  obterEmailPagadorMercadoPago,
  obterOuCriarClienteMercadoPago,
  requisitarMercadoPago,
  sanitizarRespostaMercadoPago,
} from './_mercado-pago.js';
import { aplicarCors, exigirGestorDaBarbearia, obterUrlWebhookMercadoPago } from './_seguranca.js';
import { listarCartoesMercadoPago } from './_mercado-pago-cartoes.js';

function obterUrlRetorno(req) {
  const subscriptionBackUrl = process.env.APP_URL || process.env.PUBLIC_APP_URL ||
    (process.env.VERCEL_ENV === 'production' ? 'https://parceiro.barzzo.io' : 'https://barzzo-parceiro-dev.vercel.app');
  const origin = process.env.VERCEL_ENV === 'production' ? subscriptionBackUrl : (req.headers.origin || process.env.VERCEL_URL || subscriptionBackUrl);
  if (origin?.startsWith('https://')) return `${origin.replace(/\/$/, '')}/assinatura`;
  return `${subscriptionBackUrl.replace(/\/$/, '')}/assinatura`;
}

function resolveOffer(plan, cycle) {
  const frequency = cycle === 'semestral' ? 6 : 1;
  const amount = Number(cycle === 'semestral' ? plan.preco_semestral : plan.preco_mensal);
  if (!Number.isFinite(amount) || amount <= 0) throw new Error('O preço do plano está inválido.');
  return { plan, cycle, frequency, amount };
}

export default async function handler(req, res) {
  if (aplicarCors(req, res)) return;
  if (req.method !== 'POST') return res.status(405).json({ error: 'Método não permitido' });

  try {
    const { barbearia_id, plano_identificador, ciclo = 'mensal', card_id, card_token, novo_cartao, payer_email, payment_method_id } = req.body || {};
    if (!barbearia_id || !plano_identificador) {
      return res.status(400).json({ error: 'Barbearia e plano são obrigatórios.' });
    }
    if (!['mensal', 'semestral'].includes(ciclo)) {
      return res.status(400).json({ error: 'Ciclo de assinatura inválido.' });
    }
    if (!card_token) {
      return res.status(400).json({ error: 'Informe os dados do cartão para validar a primeira cobrança.' });
    }

    const mpAccessToken = process.env.MERCADO_PAGO_ACCESS_TOKEN;
    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const supabaseSecretKey = process.env.SUPABASE_CHAVE_SECRETA;
    if (!mpAccessToken || !supabaseUrl || !supabaseSecretKey) {
      return res.status(500).json({ error: 'Configuração do serviço de assinatura incompleta.' });
    }

    const supabase = createClient(supabaseUrl, supabaseSecretKey);
    const usuario = await exigirGestorDaBarbearia(req, res, supabase, barbearia_id);
    if (!usuario) return;

    const [{ data: barbearia, error: erroBarbearia }, { data: plano, error: erroPlano }] = await Promise.all([
      supabase.from('barbearias')
        .select('id, nome, email, mercado_pago_customer_id, mercado_pago_card_id, mercado_pago_card_brand, mercado_pago_card_last_four')
        .eq('id', barbearia_id).single(),
      supabase.from('planos').select('*').eq('identificador', plano_identificador).eq('ativo', true).single(),
    ]);
    if (erroBarbearia || !barbearia) return res.status(404).json({ error: 'Barbearia não encontrada.' });
    if (erroPlano || !plano) return res.status(404).json({ error: 'Plano não encontrado ou inativo.' });
    const plano_id = plano.id;

    const { data: assinaturaAtual } = await supabase.from('assinaturas')
      .select('id, plano_id, ciclo, status, data_fim, valor, mercado_pago_subscription_id, planos(preco_mensal, preco_semestral)')
      .eq('barbearia_id', barbearia_id).eq('status', 'ativa')
      .order('criado_em', { ascending: false }).limit(1).maybeSingle();

    let trustedOffer;
    try { trustedOffer = resolveOffer(plano, ciclo); } catch (error) {
      return res.status(400).json({ error: error.message });
    }
    const { amount: valorRecorrente, frequency: meses } = trustedOffer;

    let creditoRestante = 0;
    if (assinaturaAtual && new Date(assinaturaAtual.data_fim) > new Date()) {
      const diasTotais = assinaturaAtual.ciclo === 'semestral' ? 180 : 30;
      const diasRestantes = Math.max(0, Math.ceil((new Date(assinaturaAtual.data_fim).getTime() - Date.now()) / 86400000));
      creditoRestante = Math.min(
        Number(assinaturaAtual.valor) || 0,
        Math.max(0, Number(((Number(assinaturaAtual.valor) / diasTotais) * diasRestantes).toFixed(2))),
      );
    }
    const cobrancaInicial = Math.max(0.01, Number((valorRecorrente - creditoRestante).toFixed(2)));

    let customerId = barbearia.mercado_pago_customer_id;
    let selectedCardId = novo_cartao ? null : card_id || barbearia.mercado_pago_card_id;
    const cartaoNovo = Boolean(novo_cartao);
    let brand = barbearia.mercado_pago_card_brand;
    let lastFour = barbearia.mercado_pago_card_last_four;
    let emailClienteMP = customerId ? await obterEmailClienteMercadoPago(mpAccessToken, customerId) : null;
    if (process.env.VERCEL_ENV !== 'production' && customerId && cartaoNovo && payer_email
      && ehEmailTesteLegado(emailClienteMP)
      && payer_email.trim().toLowerCase() !== emailClienteMP.trim().toLowerCase()) {
      const novoCliente = await obterOuCriarClienteMercadoPago(mpAccessToken, payer_email.trim());
      if (!novoCliente.ok || !novoCliente.id) {
        return res.status(502).json({ error: 'Não foi possível preparar o cofre do comprador de teste para o novo cartão.' });
      }
      customerId = novoCliente.id;
      emailClienteMP = payer_email.trim();
    } else if (process.env.VERCEL_ENV !== 'production' && customerId && ehEmailTesteLegado(emailClienteMP)) {
      if (!payer_email) {
        return res.status(409).json({ error: 'Informe o e-mail do comprador de teste do Mercado Pago junto com o código de segurança do cartão.' });
      }
      emailClienteMP = payer_email.trim();
    }
    const emailInformado = process.env.VERCEL_ENV === 'production'
      ? barbearia.email || ''
      : payer_email || emailClienteMP || barbearia.email || '';
    const emailPagador = obterEmailPagadorMercadoPago(emailInformado, barbearia_id);
    if (!emailPagador) {
      return res.status(400).json({ error: 'Informe o e-mail do comprador de teste do Mercado Pago.' });
    }

    if (!customerId) {
      const customer = await obterOuCriarClienteMercadoPago(mpAccessToken, emailPagador);
      if (!customer.ok || !customer.id) {
        return res.status(502).json({ error: 'Não foi possível preparar o cadastro seguro do cartão no Mercado Pago.' });
      }
      customerId = String(customer.id);
    }

    const cartoesSalvos = await listarCartoesMercadoPago(customerId, mpAccessToken);
    const cartaoSelecionado = cartaoNovo
      ? null
      : cartoesSalvos.find((cartao) => String(cartao.id) === String(selectedCardId));
    if (!cartaoNovo && !cartaoSelecionado) {
      return res.status(400).json({ error: 'O cartão selecionado não está salvo no cofre desta barbearia.' });
    }
    brand = cartaoSelecionado?.payment_method?.id || payment_method_id || brand;
    lastFour = cartaoSelecionado?.last_four_digits || lastFour;

    const assinaturaId = randomUUID();
    const referencia = JSON.stringify({
      barbearia_id,
      plano_id,
      ciclo,
      valor: valorRecorrente,
      assinatura_id: assinaturaId,
    });
    const inicio = new Date();
    const fim = new Date(inicio);
    fim.setMonth(fim.getMonth() + meses);
    const { error: erroRegistroPendente } = await supabase.from('assinaturas').insert({
      id: assinaturaId,
      barbearia_id,
      plano_id,
      ciclo,
      status: 'pendente',
      data_inicio: inicio.toISOString(),
      data_fim: inicio.toISOString(),
      valor: valorRecorrente,
      mercado_pago_subscription_sequence: 0,
      criado_em: inicio.toISOString(),
      atualizado_em: inicio.toISOString(),
    });
    if (erroRegistroPendente) throw new Error('Não foi possível iniciar o registro da assinatura.');

    const respostaPreapproval = await fetch('https://api.mercadopago.com/preapproval', {
      method: 'POST',
      headers: { Authorization: `Bearer ${mpAccessToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        reason: `Barzzo - ${plano.nome} (${ciclo === 'semestral' ? 'Semestral' : 'Mensal'})`,
        external_reference: referencia,
        payer_email: emailPagador,
        card_token_id: card_token,
        auto_recurring: {
          frequency: meses,
          frequency_type: 'months',
          transaction_amount: cobrancaInicial,
          currency_id: 'BRL',
        },
        back_url: obterUrlRetorno(req),
        status: 'authorized',
        notification_url: obterUrlWebhookMercadoPago(),
      }),
    });
    let dadosPreapproval = {};
    try { dadosPreapproval = await respostaPreapproval.json(); } catch { dadosPreapproval = {}; }
    const preapproval = { ok: respostaPreapproval.ok, status: respostaPreapproval.status, dados: dadosPreapproval };

    if (!preapproval.ok || !preapproval.dados?.id || preapproval.dados.status !== 'authorized') {
      const diagnostico = { status_http: preapproval.status, resposta: sanitizarRespostaMercadoPago(preapproval.dados) };
      console.error('[Assinatura Mercado Pago] assinatura não autorizada', JSON.stringify(diagnostico));
      if (preapproval.dados?.id) {
        await requisitarMercadoPago(`/preapproval/${encodeURIComponent(preapproval.dados.id)}`, mpAccessToken, {
          method: 'PUT', body: JSON.stringify({ status: 'canceled' }),
        });
      }
      await supabase.from('assinaturas').delete().eq('id', assinaturaId).eq('status', 'pendente');
      return res.status(502).json({ error: 'O Mercado Pago não autorizou a assinatura recorrente.', mercado_pago: diagnostico });
    }

    if (cartaoNovo) {
      let idCartaoAutorizado = preapproval.dados.card_id;
      let dadosAssinaturaMp = preapproval.dados;
      if (!idCartaoAutorizado) {
        const consultaAssinatura = await requisitarMercadoPago(
          `/preapproval/${encodeURIComponent(preapproval.dados.id)}`,
          mpAccessToken,
        );
        if (consultaAssinatura.ok) {
          dadosAssinaturaMp = consultaAssinatura.dados;
          idCartaoAutorizado = dadosAssinaturaMp?.card_id;
        }
      }
      if (!idCartaoAutorizado) {
        await requisitarMercadoPago(`/preapproval/${encodeURIComponent(preapproval.dados.id)}`, mpAccessToken, {
          method: 'PUT', body: JSON.stringify({ status: 'canceled' }),
        });
        await supabase.from('assinaturas').delete().eq('id', assinaturaId).eq('status', 'pendente');
        return res.status(502).json({ error: 'O Mercado Pago autorizou a assinatura, mas não retornou o cartão associado. A assinatura foi cancelada para evitar cobrança sem cartão gerenciável.' });
      }

      selectedCardId = String(idCartaoAutorizado);
      const cartoesAtualizados = await listarCartoesMercadoPago(customerId, mpAccessToken);
      const cartaoCriado = cartoesAtualizados.find((cartao) => String(cartao.id) === selectedCardId);
      lastFour = cartaoCriado?.last_four_digits || dadosAssinaturaMp?.card?.last_four_digits || lastFour;
      brand = cartaoCriado?.payment_method?.id || dadosAssinaturaMp?.payment_method_id || brand;
    }

    if (cobrancaInicial !== valorRecorrente) {
      const atualizarValorFuturo = await requisitarMercadoPago(
        `/preapproval/${encodeURIComponent(preapproval.dados.id)}`,
        mpAccessToken,
        { method: 'PUT', body: JSON.stringify({ auto_recurring: {
          frequency: meses,
          frequency_type: 'months',
          transaction_amount: valorRecorrente,
          currency_id: 'BRL',
        } }) },
      );
      if (!atualizarValorFuturo.ok) {
        await requisitarMercadoPago(`/preapproval/${encodeURIComponent(preapproval.dados.id)}`, mpAccessToken, {
          method: 'PUT', body: JSON.stringify({ status: 'canceled' }),
        });
        await supabase.from('assinaturas').delete().eq('id', assinaturaId).eq('status', 'pendente');
        const diagnostico = { status_http: atualizarValorFuturo.status, resposta: sanitizarRespostaMercadoPago(atualizarValorFuturo.dados) };
        console.error('[Assinatura Mercado Pago] falha ao configurar valor dos próximos ciclos', JSON.stringify(diagnostico));
        return res.status(502).json({ error: 'O pagamento inicial foi processado, mas não foi possível configurar o valor das próximas renovações. A assinatura foi cancelada; solicite suporte antes de tentar novamente.' });
      }
    }

    if (assinaturaAtual?.mercado_pago_subscription_id) {
      const cancelamentoAnterior = await requisitarMercadoPago(
        `/preapproval/${encodeURIComponent(assinaturaAtual.mercado_pago_subscription_id)}`,
        mpAccessToken,
        { method: 'PUT', body: JSON.stringify({ status: 'canceled' }) },
      );
      if (!cancelamentoAnterior.ok) {
        await requisitarMercadoPago(`/preapproval/${encodeURIComponent(preapproval.dados.id)}`, mpAccessToken, {
          method: 'PUT', body: JSON.stringify({ status: 'canceled' }),
        });
        await supabase.from('assinaturas').delete().eq('id', assinaturaId);
        return res.status(502).json({ error: 'Não foi possível trocar a assinatura atual com segurança. Nenhuma nova renovação foi mantida.' });
      }
    }

    if (assinaturaAtual) {
      const { error } = await supabase.from('assinaturas').update({
        status: 'cancelada', data_cancelamento: inicio.toISOString(), atualizado_em: inicio.toISOString(),
      }).eq('id', assinaturaAtual.id);
      if (error) throw new Error('Não foi possível atualizar a assinatura anterior.');
    }

    const { data: novaAssinatura, error: erroNova } = await supabase.from('assinaturas').update({
      status: 'ativa',
      data_inicio: inicio.toISOString(),
      data_fim: fim.toISOString(),
      valor: valorRecorrente,
      mercado_pago_subscription_id: String(preapproval.dados.id),
      mercado_pago_subscription_sequence: 1,
      atualizado_em: new Date().toISOString(),
    }).eq('id', assinaturaId).select().single();
    if (erroNova || !novaAssinatura) {
      await requisitarMercadoPago(`/preapproval/${encodeURIComponent(preapproval.dados.id)}`, mpAccessToken, {
        method: 'PUT', body: JSON.stringify({ status: 'canceled' }),
      });
      await supabase.from('assinaturas').delete().eq('id', assinaturaId);
      throw new Error('Falha ao registrar a assinatura autorizada no Barzzo.');
    }

    const { error: erroAtualizacaoBarbearia } = await supabase.from('barbearias').update({
      status_assinatura: 'ativo',
      mercado_pago_customer_id: customerId,
      mercado_pago_card_id: selectedCardId,
      mercado_pago_card_last_four: lastFour,
      mercado_pago_card_brand: brand,
      recorrencia_ativa: true,
      atualizado_em: inicio.toISOString(),
    }).eq('id', barbearia_id);
    if (erroAtualizacaoBarbearia) throw new Error('Falha ao atualizar o estado da assinatura da barbearia.');

    await supabase.from('logs_auditoria').insert({
      usuario_id: usuario.id,
      barbearia_id,
      acao: 'assinatura_mercado_pago_autorizada',
      entidade: 'assinaturas',
      entidade_id: assinaturaId,
      dados_novos: { plano_id, ciclo, valor: valorRecorrente, mercado_pago_subscription_id: String(preapproval.dados.id) },
    });

    return res.status(200).json({
      sucesso: true,
      mensagem: 'Assinatura recorrente ativada pelo Mercado Pago.',
      assinatura: novaAssinatura,
      valor_cobrado_inicial: cobrancaInicial,
      credito_aplicado: creditoRestante,
      valor_recorrente: valorRecorrente,
      proxima_renovacao: fim.toISOString(),
    });
  } catch (err) {
    console.error('[Assinatura Mercado Pago]', err?.message || 'Erro inesperado');
    return res.status(500).json({ error: 'Erro ao processar a assinatura recorrente.' });
  }
}

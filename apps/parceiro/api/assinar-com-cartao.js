import { randomUUID } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import {
  obterEmailClienteMercadoPago,
  obterEmailPagadorMercadoPago,
  obterOuCriarClienteMercadoPago,
  requisitarMercadoPago,
  sanitizarRespostaMercadoPago,
} from './_mercado-pago.js';
import { aplicarCors, exigirGestorDaBarbearia, obterUrlWebhookMercadoPago } from './_seguranca.js';
import { listarCartoesMercadoPago } from './_mercado-pago-cartoes.js';
import { classificarPedido, MESES_POR_CICLO } from './_calculo-assinatura.js';
import { conciliarAssinatura, encerrarAssinaturas } from './_conciliacao.js';

function obterUrlRetorno(req) {
  const subscriptionBackUrl = process.env.APP_URL || process.env.PUBLIC_APP_URL ||
    (process.env.VERCEL_ENV === 'production' ? 'https://parceiro.barzzo.io' : 'https://barzzo-parceiro-dev.vercel.app');
  const origin = process.env.VERCEL_ENV === 'production' ? subscriptionBackUrl : (req.headers.origin || process.env.VERCEL_URL || subscriptionBackUrl);
  if (origin?.startsWith('https://')) return `${origin.replace(/\/$/, '')}/assinatura`;
  return `${subscriptionBackUrl.replace(/\/$/, '')}/assinatura`;
}

export default async function handler(req, res) {
  if (aplicarCors(req, res)) return;
  if (req.method !== 'POST') return res.status(405).json({ error: 'Método não permitido' });

  try {
    const { barbearia_id, plano_identificador, ciclo = 'mensal', card_id, card_token, novo_cartao, payment_method_id, simular } = req.body || {};
    if (!barbearia_id || !plano_identificador) {
      return res.status(400).json({ error: 'Barbearia e plano são obrigatórios.' });
    }
    if (!MESES_POR_CICLO[ciclo]) {
      return res.status(400).json({ error: 'Ciclo de assinatura inválido.' });
    }
    if (!card_token && !simular) {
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

    const [{ data: barbearia, error: erroBarbearia }, { data: plano, error: erroPlano }, { data: planoPro }] = await Promise.all([
      supabase.from('barbearias')
        .select('id, nome, email, matriz_id, trial_fim, mercado_pago_customer_id, mercado_pago_card_id, mercado_pago_card_brand, mercado_pago_card_last_four')
        .eq('id', barbearia_id).single(),
      supabase.from('planos').select('*').eq('identificador', plano_identificador).eq('ativo', true).single(),
      supabase.from('planos').select('ordem').eq('identificador', 'pro').single(),
    ]);
    if (erroBarbearia || !barbearia) return res.status(404).json({ error: 'Barbearia não encontrada.' });
    if (barbearia.matriz_id) return res.status(409).json({ error: 'A assinatura das filiais é gerenciada pela matriz.' });
    if (erroPlano || !plano) return res.status(404).json({ error: 'Plano não encontrado ou inativo.' });
    const plano_id = plano.id;

    // Um pedido anterior ainda em andamento pode já ter sido confirmado.
    const { data: emAndamento } = await supabase.from('assinaturas')
      .select('mercado_pago_subscription_id')
      .eq('barbearia_id', barbearia_id).in('status', ['pendente', 'agendada']).maybeSingle();
    if (emAndamento?.mercado_pago_subscription_id && !simular) {
      await conciliarAssinatura(emAndamento.mercado_pago_subscription_id);
    }

    const { data: assinaturaAtual, error: erroAtual } = await supabase.from('assinaturas')
      .select('id, plano_id, ciclo, status, data_fim, valor, planos(ordem)')
      .eq('barbearia_id', barbearia_id).eq('status', 'ativa').maybeSingle();
    if (erroAtual) throw new Error('Não foi possível consultar a assinatura atual.');

    let pedido;
    try {
      pedido = classificarPedido({
        plano, ciclo, assinaturaAtual, planoAtual: assinaturaAtual?.planos,
        trialFim: barbearia.trial_fim, planoPro,
      });
    } catch (error) {
      return res.status(400).json({ error: error.message });
    }
    if (pedido.tipo === 'recusada') return res.status(409).json({ error: pedido.motivo });

    // Assinar durante o teste um plano com menos profissionais exige já estar dentro do limite.
    if (pedido.tipo === 'agendada' && plano.limite_profissionais !== null) {
      const { data: profissionais, error } = await supabase.from('profissionais')
        .select('id, usuario_id').eq('barbearia_id', barbearia_id).eq('ativo', true);
      if (error) throw new Error('Não foi possível conferir os profissionais.');
      if (new Set(profissionais.map((p) => p.usuario_id || p.id)).size > plano.limite_profissionais) {
        return res.status(409).json({ error: `O ${plano.nome} permite até ${plano.limite_profissionais} profissional(is). Desative os excedentes ou escolha um plano maior.` });
      }
    }

    const resumo = {
      tipo: pedido.tipo,
      valor_cobrado_inicial: pedido.cobranca,
      credito_aplicado: pedido.credito,
      valor_recorrente: pedido.valorRecorrente,
      primeira_cobranca_em: pedido.inicioCobranca || null,
    };
    if (simular) return res.status(200).json({ simulacao: true, ...resumo });

    const { valorRecorrente, cobranca: cobrancaInicial } = pedido;
    const meses = MESES_POR_CICLO[ciclo];
    const agendada = pedido.tipo === 'agendada';

    let customerId = barbearia.mercado_pago_customer_id;
    let selectedCardId = novo_cartao ? null : card_id || barbearia.mercado_pago_card_id;
    const cartaoNovo = Boolean(novo_cartao);
    let brand = barbearia.mercado_pago_card_brand;
    let lastFour = barbearia.mercado_pago_card_last_four;
    let emailClienteMP = customerId ? await obterEmailClienteMercadoPago(mpAccessToken, customerId) : null;
    const emailPagador = obterEmailPagadorMercadoPago(barbearia.email, barbearia_id);
    if (!emailPagador) {
      return res.status(400).json({ error: 'Não foi possível definir o e-mail do titular para a assinatura.' });
    }

    if (process.env.VERCEL_ENV !== 'production' && customerId
      && String(emailClienteMP || '').trim().toLowerCase() !== emailPagador.trim().toLowerCase()) {
      if (!cartaoNovo) {
        return res.status(409).json({ error: 'O cartão salvo pertence a outro usuário de teste. Escolha um cartão desse comprador ou informe um cartão novo.' });
      }
      const novoCliente = await obterOuCriarClienteMercadoPago(mpAccessToken, emailPagador);
      if (!novoCliente.ok || !novoCliente.id) {
        return res.status(502).json({ error: 'Não foi possível preparar o cofre do comprador de teste para o novo cartão.' });
      }
      customerId = novoCliente.id;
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

    const encerradas = await encerrarAssinaturas(barbearia_id, ['pendente', 'agendada']);
    if (!encerradas.ok) {
      return res.status(502).json({ error: 'Não foi possível substituir o pedido anterior. Tente novamente em instantes.' });
    }

    const assinaturaId = randomUUID();
    const referencia = JSON.stringify({
      barbearia_id,
      plano_id,
      ciclo,
      valor: valorRecorrente,
      assinatura_id: assinaturaId,
    });
    const inicio = new Date();
    const inicioPeriodo = agendada ? pedido.inicioCobranca : inicio.toISOString();
    const { error: erroRegistroPendente } = await supabase.from('assinaturas').insert({
      id: assinaturaId,
      barbearia_id,
      plano_id,
      ciclo,
      status: 'pendente',
      forma_pagamento: 'cartao',
      data_inicio: inicioPeriodo,
      data_fim: inicioPeriodo,
      valor: valorRecorrente,
      valor_primeira_cobranca: cobrancaInicial,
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
          ...(agendada ? { start_date: pedido.inicioCobranca } : {}),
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
          method: 'PUT', body: JSON.stringify({ status: 'cancelled' }),
        });
      }
      await supabase.from('assinaturas').delete().eq('id', assinaturaId).eq('status', 'pendente');
      return res.status(502).json({ error: 'O Mercado Pago não autorizou a assinatura recorrente.', mercado_pago: diagnostico });
    }

    // Vínculo gravado antes das demais etapas: as notificações já conseguem localizar a assinatura.
    const { error: erroVinculo } = await supabase.from('assinaturas')
      .update({ mercado_pago_subscription_id: String(preapproval.dados.id) }).eq('id', assinaturaId);
    if (erroVinculo) {
      await requisitarMercadoPago(`/preapproval/${encodeURIComponent(preapproval.dados.id)}`, mpAccessToken, {
        method: 'PUT', body: JSON.stringify({ status: 'cancelled' }),
      });
      await supabase.from('assinaturas').delete().eq('id', assinaturaId).eq('status', 'pendente');
      throw new Error('Falha ao registrar a assinatura autorizada no Barzzo.');
    }

    if (cartaoNovo) {
      let idCartaoAutorizado = preapproval.dados.card_id;
      let dadosAssinaturaMp = preapproval.dados;
      // O Mercado Pago associa o cartão de forma assíncrona: consulta algumas vezes antes de desistir.
      for (let tentativa = 0; !idCartaoAutorizado && tentativa < 5; tentativa += 1) {
        if (tentativa > 0) await new Promise((resolver) => setTimeout(resolver, 1500));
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
          method: 'PUT', body: JSON.stringify({ status: 'cancelled' }),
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

    const { error: erroAtualizacaoBarbearia } = await supabase.from('barbearias').update({
      mercado_pago_customer_id: customerId,
      mercado_pago_card_id: selectedCardId,
      mercado_pago_card_last_four: lastFour,
      mercado_pago_card_brand: brand,
      atualizado_em: new Date().toISOString(),
    }).eq('id', barbearia_id);
    if (erroAtualizacaoBarbearia) throw new Error('Falha ao registrar o cartão da assinatura.');

    if (agendada) {
      const { error } = await supabase.from('assinaturas').update({ status: 'agendada' })
        .eq('id', assinaturaId).eq('status', 'pendente');
      if (error) throw new Error('Falha ao agendar a assinatura.');
    }

    await supabase.from('logs_auditoria').insert({
      usuario_id: usuario.id,
      barbearia_id,
      acao: 'assinatura_mercado_pago_criada',
      entidade: 'assinaturas',
      entidade_id: assinaturaId,
      dados_novos: { plano_id, ciclo, tipo: pedido.tipo, valor: valorRecorrente, mercado_pago_subscription_id: String(preapproval.dados.id) },
    });

    // O acesso só é liberado por fatura aprovada; se ela já existir, é aplicada agora.
    let situacao = agendada ? 'agendada' : 'pendente';
    try {
      const conciliada = await conciliarAssinatura(String(preapproval.dados.id));
      situacao = conciliada.status || situacao;
    } catch (error) {
      console.error('[Assinatura Mercado Pago] conciliação adiada', error?.message || 'Erro inesperado');
    }
    if (situacao === 'cancelada') {
      return res.status(402).json({ error: 'O pagamento foi recusado. Confira o cartão e tente novamente.' });
    }

    const mensagens = {
      ativa: 'Pagamento confirmado. Sua assinatura está ativa.',
      agendada: `Assinatura agendada. A primeira cobrança será no fim do teste, em ${new Date(pedido.inicioCobranca || inicio).toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' })}.`,
      pendente: 'Pagamento em processamento. O plano é liberado após a confirmação do Mercado Pago, o que pode levar cerca de 1 hora.',
    };
    return res.status(200).json({
      sucesso: true,
      situacao,
      mensagem: mensagens[situacao] || mensagens.pendente,
      assinatura_id: assinaturaId,
      ...resumo,
    });
  } catch (err) {
    console.error('[Assinatura Mercado Pago]', err?.message || 'Erro inesperado');
    return res.status(500).json({ error: 'Erro ao processar a assinatura recorrente.' });
  }
}

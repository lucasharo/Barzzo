// Aplica no Barzzo o estado real de uma assinatura do Mercado Pago.
// É a única porta de transição: webhook, checkout, cancelamento e rotina usam estas funções.
// Idempotente e independente da ordem das notificações.

const MESES_POR_CICLO = { mensal: 1, semestral: 6, anual: 12 };

export async function requisitarMercadoPago(caminho, accessToken, opcoes = {}) {
  const resposta = await fetch(`https://api.mercadopago.com${caminho}`, {
    ...opcoes,
    headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json', ...(opcoes.headers || {}) },
  });
  let dados = {};
  try { dados = await resposta.json(); } catch { dados = {}; }
  return { ok: resposta.ok, status: resposta.status, dados };
}

const CAMPOS = 'id, barbearia_id, ciclo, status, valor, mercado_pago_subscription_id, reajuste_pendente, cancelar_no_mp';
const ESTORNADOS = new Set(['refunded', 'charged_back']);

async function chamar(supabase, funcao, parametros) {
  const { data, error } = await supabase.rpc(funcao, parametros);
  if (error) throw new Error(`Falha em ${funcao}: ${error.message}`);
  return data;
}

export async function consultar(accessToken, caminho) {
  const resposta = await requisitarMercadoPago(caminho, accessToken);
  if (!resposta.ok) {
    const erro = new Error(`Mercado Pago respondeu ${resposta.status} em uma consulta de assinatura.`);
    erro.statusMercadoPago = resposta.status;
    throw erro;
  }
  return resposta.dados;
}

export async function cancelarNoMercadoPago(accessToken, preapprovalId) {
  const caminho = `/preapproval/${encodeURIComponent(preapprovalId)}`;
  const resposta = await requisitarMercadoPago(caminho, accessToken, {
    method: 'PUT', body: JSON.stringify({ status: 'cancelled' }),
  });
  if (resposta.ok) return true;
  const atual = await requisitarMercadoPago(caminho, accessToken);
  return atual.ok && atual.dados.status === 'cancelled';
}

/** Cancela no provedor as assinaturas substituídas e reajusta o valor após um upgrade pago. */
export async function concluirPendencias(supabase, accessToken, barbeariaId) {
  let consulta = supabase.from('assinaturas').select(CAMPOS).or('cancelar_no_mp.eq.true,reajuste_pendente.eq.true');
  if (barbeariaId) consulta = consulta.eq('barbearia_id', barbeariaId);
  const { data, error } = await consulta.limit(50);
  if (error) throw new Error('Não foi possível listar as pendências de assinatura.');

  let falhas = 0;
  for (const linha of data || []) {
    if (!linha.mercado_pago_subscription_id) continue;
    if (linha.cancelar_no_mp) {
      if (await cancelarNoMercadoPago(accessToken, linha.mercado_pago_subscription_id)) {
        await supabase.from('assinaturas').update({ cancelar_no_mp: false, reajuste_pendente: false }).eq('id', linha.id);
      } else falhas += 1;
    } else if (linha.reajuste_pendente && linha.status === 'ativa') {
      const resposta = await requisitarMercadoPago(
        `/preapproval/${encodeURIComponent(linha.mercado_pago_subscription_id)}`, accessToken,
        { method: 'PUT', body: JSON.stringify({ auto_recurring: {
          frequency: MESES_POR_CICLO[linha.ciclo], frequency_type: 'months',
          transaction_amount: Number(linha.valor), currency_id: 'BRL',
        } }) },
      );
      if (resposta.ok) await supabase.from('assinaturas').update({ reajuste_pendente: false }).eq('id', linha.id);
      else falhas += 1;
    }
  }
  return { falhas };
}

async function localizarAssinatura(supabase, preapproval) {
  const { data, error } = await supabase.from('assinaturas').select(CAMPOS)
    .eq('mercado_pago_subscription_id', String(preapproval.id)).limit(1).maybeSingle();
  if (error) throw new Error('Não foi possível localizar a assinatura.');
  if (data) return data;

  // A notificação pode chegar antes de o checkout gravar o vínculo.
  let referencia = {};
  try { referencia = JSON.parse(preapproval.external_reference) || {}; } catch { return null; }
  if (!referencia.assinatura_id) return null;
  const vinculo = await supabase.from('assinaturas')
    .update({ mercado_pago_subscription_id: String(preapproval.id) })
    .eq('id', referencia.assinatura_id).eq('barbearia_id', referencia.barbearia_id)
    .is('mercado_pago_subscription_id', null).select(CAMPOS).maybeSingle();
  if (vinculo.error) throw new Error('Não foi possível vincular a assinatura.');
  return vinculo.data;
}

export async function conciliarAssinatura(supabase, accessToken, preapprovalId) {
  const id = encodeURIComponent(preapprovalId);
  const preapproval = await consultar(accessToken, `/preapproval/${id}`);
  const assinatura = await localizarAssinatura(supabase, preapproval);
  if (!assinatura) return { encontrada: false };

  const busca = await consultar(accessToken, `/authorized_payments/search?preapproval_id=${id}`);
  const faturas = [...(busca.results || [])].sort((a, b) => String(a.date_created).localeCompare(String(b.date_created)));
  const resultados = [];

  for (const fatura of faturas) {
    const pagamentoId = fatura.payment?.id ? String(fatura.payment.id) : null;
    if (!pagamentoId) continue;
    const situacao = fatura.payment.status;
    const dados = { p_assinatura_id: assinatura.id, p_mp_payment_id: pagamentoId, p_valor: Number(fatura.transaction_amount) || null };
    if (situacao === 'approved') {
      resultados.push(await chamar(supabase, 'registrar_pagamento_assinatura', dados));
    } else if (situacao === 'rejected') {
      resultados.push(await chamar(supabase, 'registrar_recusa_assinatura', dados));
    } else if (ESTORNADOS.has(situacao)) {
      resultados.push(await chamar(supabase, 'registrar_estorno_assinatura', { p_mp_payment_id: pagamentoId }));
    }
  }

  await chamar(supabase, 'atualizar_recorrencia_assinatura', {
    p_assinatura_id: assinatura.id,
    p_status_mp: preapproval.status === 'canceled' ? 'cancelled' : preapproval.status,
  });
  await concluirPendencias(supabase, accessToken, assinatura.barbearia_id);

  const { data: final } = await supabase.from('assinaturas').select('status').eq('id', assinatura.id).maybeSingle();
  return { encontrada: true, assinatura_id: assinatura.id, status: final?.status || null, resultados };
}

/** Cancela no Mercado Pago e no Barzzo toda assinatura em aberto da barbearia (ou só as indicadas). */
export async function encerrarAssinaturas(supabase, accessToken, barbeariaId, status = ['ativa', 'agendada', 'pendente']) {
  const { data, error } = await supabase.from('assinaturas')
    .select('id, status, data_fim, mercado_pago_subscription_id')
    .eq('barbearia_id', barbeariaId).in('status', status);
  if (error) throw new Error('Não foi possível consultar as assinaturas.');

  for (const linha of data || []) {
    if (linha.mercado_pago_subscription_id
      && !await cancelarNoMercadoPago(accessToken, linha.mercado_pago_subscription_id)) {
      return { ok: false, assinaturas: data };
    }
    await chamar(supabase, 'atualizar_recorrencia_assinatura', { p_assinatura_id: linha.id, p_status_mp: 'cancelled' });
  }
  return { ok: true, assinaturas: data || [] };
}

/** Rotina periódica: recupera notificações perdidas e ações não concluídas. */
/** Desistência no prazo de 7 dias: cancela a renovação, devolve os pagamentos aprovados e encerra o acesso. */
export async function desistirAssinatura(supabase, accessToken, barbeariaId, agora = Date.now()) {
  const { data: assinatura, error } = await supabase.from('assinaturas')
    .select('id, status, criado_em, mercado_pago_subscription_id')
    .eq('barbearia_id', barbeariaId).in('status', ['ativa', 'agendada', 'pendente'])
    .order('criado_em', { ascending: false }).limit(1).maybeSingle();
  if (error) throw new Error('Não foi possível consultar a assinatura.');
  if (!assinatura) return { ok: false, motivo: 'sem_assinatura' };
  if (agora - new Date(assinatura.criado_em).getTime() > 7 * 86400000) {
    return { ok: false, motivo: 'prazo_encerrado' };
  }

  // Primeiro impede novas cobranças; depois devolve o que já foi pago.
  if (assinatura.mercado_pago_subscription_id
    && !await cancelarNoMercadoPago(accessToken, assinatura.mercado_pago_subscription_id)) {
    throw new Error('O Mercado Pago não confirmou o cancelamento da renovação.');
  }

  const { data: pagamentos, error: erroPagamentos } = await supabase.from('assinaturas_pagamentos')
    .select('mercado_pago_payment_id').eq('assinatura_id', assinatura.id).eq('status', 'aprovado');
  if (erroPagamentos) throw new Error('Não foi possível listar os pagamentos.');

  let reembolsos = 0;
  for (const pagamento of pagamentos || []) {
    const id = encodeURIComponent(pagamento.mercado_pago_payment_id);
    const atual = await consultar(accessToken, `/v1/payments/${id}`);
    if (atual.status === 'refunded') continue;
    const reembolso = await requisitarMercadoPago(`/v1/payments/${id}/refunds`, accessToken, { method: 'POST', body: JSON.stringify({}) });
    if (!reembolso.ok) throw new Error(`O Mercado Pago não confirmou a devolução do pagamento ${pagamento.mercado_pago_payment_id}.`);
    reembolsos += 1;
  }

  const resultado = await chamar(supabase, 'registrar_desistencia_assinatura', { p_assinatura_id: assinatura.id });
  return { ok: true, resultado, reembolsos };
}

export async function conciliarPendentes(supabase, accessToken, agora = Date.now()) {
  const dia = 86400000;
  const { data, error } = await supabase.from('assinaturas')
    .select('mercado_pago_subscription_id')
    .not('mercado_pago_subscription_id', 'is', null)
    .in('status', ['pendente', 'agendada', 'ativa', 'vencida'])
    .gte('data_fim', new Date(agora - 15 * dia).toISOString())
    .lte('data_fim', new Date(agora + 3 * dia).toISOString())
    .order('data_fim').limit(50);
  if (error) throw new Error('Não foi possível listar as assinaturas.');

  let falhas = 0;
  for (const linha of data) {
    try {
      await conciliarAssinatura(supabase, accessToken, linha.mercado_pago_subscription_id);
    } catch (erro) {
      falhas += 1;
      console.error('[Conciliação]', erro?.message || 'Erro inesperado');
    }
  }
  falhas += (await concluirPendencias(supabase, accessToken)).falhas;
  return { conferidas: data.length, falhas };
}

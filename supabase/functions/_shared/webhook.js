import { conciliarAssinatura, conciliarPendentes, consultar, desistirAssinatura, encerrarAssinaturas } from './conciliacao.js';

const resposta = (status, corpo) => ({ status, corpo });

/** Confere o HMAC x-signature. Sem segredo configurado não há o que conferir: o estado é sempre consultado no provedor. */
export async function assinaturaValida(segredo, cabecalhos, dataId) {
  if (!segredo) return true;
  const partes = Object.fromEntries(String(cabecalhos['x-signature'] || '').split(',')
    .map((parte) => parte.split('=').map((trecho) => trecho.trim())));
  const requestId = String(cabecalhos['x-request-id'] || '');
  if (!partes.ts || !partes.v1 || !requestId || !dataId) return false;
  const codificar = new TextEncoder();
  const chave = await crypto.subtle.importKey('raw', codificar.encode(segredo), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const manifesto = `id:${String(dataId).toLowerCase()};request-id:${requestId};ts:${partes.ts};`;
  const bytes = new Uint8Array(await crypto.subtle.sign('HMAC', chave, codificar.encode(manifesto)));
  const esperada = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  if (esperada.length !== partes.v1.length) return false;
  let diferenca = 0;
  for (let i = 0; i < esperada.length; i += 1) diferenca |= esperada.charCodeAt(i) ^ partes.v1.charCodeAt(i);
  return diferenca === 0;
}

// A notificação só indica o que mudou: o estado é sempre consultado no Mercado Pago.
async function processar(supabase, accessToken, tipo, dataId, body) {
  const id = encodeURIComponent(dataId);

  if (tipo === 'subscription_authorized_payment') {
    const fatura = await consultar(accessToken, `/authorized_payments/${id}`);
    if (fatura.preapproval_id) await conciliarAssinatura(supabase, accessToken, String(fatura.preapproval_id));
    return;
  }
  if (tipo === 'subscription_preapproval' || tipo === 'preapproval') {
    await conciliarAssinatura(supabase, accessToken, String(dataId));
    return;
  }

  if (tipo === 'payment' || tipo.includes('chargeback') || tipo.includes('dispute')) {
    let pagamentos = [String(dataId)];
    if (tipo === 'payment') {
      const pagamento = await consultar(accessToken, `/v1/payments/${id}`);
      if (!['refunded', 'charged_back'].includes(pagamento.status)) return;
    } else {
      const contestacao = await consultar(accessToken, `/v1/chargebacks/${id}`);
      pagamentos = (contestacao.payments || []).map((p) => String(p?.id || p));
    }
    for (const pagamentoId of pagamentos) {
      const { error } = await supabase.rpc('registrar_estorno_assinatura', { p_mp_payment_id: pagamentoId });
      if (error) throw new Error(`Falha ao registrar estorno: ${error.message}`);
    }
    return;
  }

  if (tipo.includes('card')) {
    const { data: barbearia } = await supabase.from('barbearias')
      .select('id, mercado_pago_customer_id').eq('mercado_pago_card_id', dataId).maybeSingle();
    if (!barbearia?.mercado_pago_customer_id) return;
    const cartao = await consultar(accessToken, `/v1/customers/${encodeURIComponent(barbearia.mercado_pago_customer_id)}/cards/${id}`);
    const { error } = await supabase.from('barbearias').update({
      mercado_pago_card_last_four: cartao.last_four_digits,
      mercado_pago_card_brand: cartao.payment_method?.id,
      atualizado_em: new Date().toISOString(),
    }).eq('id', barbearia.id);
    if (error) throw new Error('Falha ao atualizar o cartão.');
    return;
  }

  if (tipo.includes('claim') || tipo.includes('fraud')) {
    const { error } = await supabase.from('logs_auditoria').insert({
      acao: 'reclamacao_recebida', entidade: 'mercadopago', dados_novos: { evento: tipo, id: dataId, payload: body },
    });
    if (error) throw new Error('Falha ao registrar a reclamação.');
  }
}

export async function tratarNotificacao({ supabase, accessToken, segredo, cabecalhos, query, body }) {
  const tipo = String(body.type || body.topic || query.type || query.topic || 'desconhecido').toLowerCase();
  const dataId = body.data?.id || body.id || query['data.id'] || query.id;
  if (!await assinaturaValida(segredo, cabecalhos, query['data.id'] || body.data?.id)) {
    return resposta(401, { error: 'Assinatura do webhook inválida.' });
  }
  if (!dataId) return resposta(200, { status: 'ignored', message: 'ID ausente no payload do webhook' });
  const eventoId = `${tipo}_${dataId}_${body.action || 'notify'}`;

  try {
    // O registro é só auditoria: um evento repetido é reprocessado, pois o estado pode ter mudado.
    const { error: erroRegistro } = await supabase.from('eventos_webhook_mercadopago').upsert({
      evento_id: eventoId, tipo, payload: body, status: 'recebido', erro: null,
      recebido_em: new Date().toISOString(),
    }, { onConflict: 'evento_id' });
    if (erroRegistro) throw new Error('Falha ao registrar o evento.');

    try {
      await processar(supabase, accessToken, tipo, dataId, body);
    } catch (erro) {
      // Identificador inexistente (ex.: simulação do painel): repetir não adianta.
      if (erro.statusMercadoPago !== 404) throw erro;
    }

    await supabase.from('eventos_webhook_mercadopago')
      .update({ status: 'processado', processado_em: new Date().toISOString() }).eq('evento_id', eventoId);
    return resposta(200, { status: 'success' });
  } catch (erro) {
    console.error('[Webhook Mercado Pago]', erro?.message || 'Erro inesperado');
    await supabase.from('eventos_webhook_mercadopago')
      .update({ status: 'erro', erro: String(erro?.message || 'Erro inesperado').slice(0, 500) }).eq('evento_id', eventoId);
    // 500 faz o Mercado Pago repetir a notificação.
    return resposta(500, { error: 'Não foi possível processar a notificação.' });
  }
}

/** Ações chamadas pelo backend (chave de serviço) ou pela rotina do banco (segredo do Vault). */
export async function tratarAcao({ supabase, accessToken, chaveServico, cabecalhos, body }) {
  const doBackend = Boolean(chaveServico) && cabecalhos.authorization === `Bearer ${chaveServico}`;
  let daRotina = false;
  if (!doBackend && body.acao === 'rotina') {
    const { data } = await supabase.rpc('obter_configuracao_conciliacao');
    const segredo = data?.BARZZO_CONCILIACAO_SECRET;
    daRotina = Boolean(segredo) && cabecalhos['x-barzzo-webhook-secret'] === segredo;
  }
  if (!doBackend && !daRotina) return resposta(401, { error: 'Não autorizado.' });

  try {
    if (body.acao === 'rotina') return resposta(200, await conciliarPendentes(supabase, accessToken));
    if (body.acao === 'conciliar' && body.preapproval_id) {
      return resposta(200, await conciliarAssinatura(supabase, accessToken, String(body.preapproval_id)));
    }
    if (body.acao === 'desistir' && body.barbearia_id) {
      return resposta(200, await desistirAssinatura(supabase, accessToken, body.barbearia_id));
    }
    if (body.acao === 'encerrar' && body.barbearia_id) {
      return resposta(200, await encerrarAssinaturas(supabase, accessToken, body.barbearia_id, body.status));
    }
    return resposta(400, { error: 'Ação inválida.' });
  } catch (erro) {
    console.error('[Assinatura]', erro?.message || 'Erro inesperado');
    return resposta(500, { error: 'Não foi possível atualizar a assinatura.' });
  }
}

// A conciliação roda na Edge Function do Supabase (supabase/functions/mercadopago-webhook).
async function chamarFuncao(corpo) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL;
  const chave = process.env.SUPABASE_CHAVE_SECRETA || process.env.SUPABASE_SERVICE_ROLE_KEY;
  const resposta = await fetch(`${url}/functions/v1/mercadopago-webhook`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${chave}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(corpo),
  });
  const dados = await resposta.json().catch(() => ({}));
  if (!resposta.ok) throw new Error(dados.error || 'Não foi possível atualizar a assinatura.');
  return dados;
}

export function conciliarAssinatura(preapprovalId) {
  return chamarFuncao({ acao: 'conciliar', preapproval_id: preapprovalId });
}

/** Cancela no Mercado Pago e no Barzzo as assinaturas em aberto (ou só as dos status indicados). */
export function encerrarAssinaturas(barbeariaId, status) {
  return chamarFuncao({ acao: 'encerrar', barbearia_id: barbeariaId, status });
}

/** Desistência no prazo de 7 dias: cancela a renovação, devolve os pagamentos e encerra o acesso. */
export function desistirAssinatura(barbeariaId) {
  return chamarFuncao({ acao: 'desistir', barbearia_id: barbeariaId });
}

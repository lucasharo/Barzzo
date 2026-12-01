const API_MP = 'https://api.mercadopago.com';

export async function requisitarMercadoPago(caminho, accessToken, opcoes = {}) {
  const resposta = await fetch(`${API_MP}${caminho}`, {
    ...opcoes,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
      ...(opcoes.headers || {}),
    },
  });

  let dados = {};
  try {
    dados = await resposta.json();
  } catch {
    dados = {};
  }

  return { ok: resposta.ok, status: resposta.status, dados };
}

const CAMPOS_SENSIVEIS_MP = new Set([
  'access_token', 'authorization', 'card', 'card_number', 'card_token', 'client_secret',
  'cvv', 'email', 'identification', 'payer', 'phone', 'security_code', 'token',
  'external_reference', 'metadata',
]);

export function sanitizarRespostaMercadoPago(valor) {
  if (Array.isArray(valor)) return valor.map(sanitizarRespostaMercadoPago);
  if (!valor || typeof valor !== 'object') return valor;

  return Object.fromEntries(
    Object.entries(valor)
      .filter(([chave]) => !CAMPOS_SENSIVEIS_MP.has(chave.toLowerCase()))
      .map(([chave, conteudo]) => [chave, sanitizarRespostaMercadoPago(conteudo)])
  );
}

export async function criarTokenDeCartaoSalvo(accessToken, cardId) {
  return requisitarMercadoPago('/v1/card_tokens', accessToken, {
    method: 'POST',
    body: JSON.stringify({ card_id: String(cardId) }),
  });
}

export const EMAIL_COMPRADOR_TESTE_BARBEARIA_02 = 'test_user_2184637000548450977@testuser.com';

export function obterEmailPagadorMercadoPago(emailReal, _barbeariaId) {
  if (process.env.VERCEL_ENV !== 'production') return EMAIL_COMPRADOR_TESTE_BARBEARIA_02;
  const email = String(emailReal || '').trim();
  return email || null;
}

export function ehEmailTesteLegado(email) {
  return /^test_payer_[0-9]{1,10}@testuser\.com$/i.test(String(email || '').trim());
}

export async function obterOuCriarClienteMercadoPago(accessToken, email) {
  const criado = await requisitarMercadoPago('/v1/customers', accessToken, {
    method: 'POST',
    body: JSON.stringify({ email }),
  });
  if (criado.ok && criado.dados.id) return { ok: true, id: String(criado.dados.id) };

  const busca = await requisitarMercadoPago(`/v1/customers/search?email=${encodeURIComponent(email)}`, accessToken);
  const clienteExistente = busca.dados.results?.find((cliente) => cliente.email === email);
  if (busca.ok && clienteExistente?.id) return { ok: true, id: String(clienteExistente.id) };
  return { ok: false };
}

export async function obterEmailClienteMercadoPago(accessToken, customerId) {
  const cliente = await requisitarMercadoPago(`/v1/customers/${encodeURIComponent(customerId)}`, accessToken);
  return cliente.ok ? cliente.dados.email || null : null;
}

export function extrairReferenciasDaRede(pagamento) {
  const referencia = pagamento?.expanded?.gateway?.reference || {};
  return {
    mercado_pago_referencia_id: pagamento?.id ? String(pagamento.id) : null,
    mercado_pago_network_transaction_id: referencia.network_transaction_id || null,
    mercado_pago_network_transaction_link_id: referencia.network_transaction_link_id || null,
  };
}

export function payloadPontoDeInteracao({
  assinaturaId,
  sequencia,
  referenciaId,
  networkTransactionId,
  networkTransactionLinkId,
  primeiraTransacao = false,
}) {
  const dadosTransacao = {
    first_transaction: primeiraTransacao,
    storage: primeiraTransacao ? 'store' : 'stored',
    transaction_initiator: primeiraTransacao ? 'customer' : 'merchant',
    subscription_id: String(assinaturaId),
    subscription_sequence: { number: sequencia },
  };

  if (networkTransactionId) {
    dadosTransacao.network_data = { transaction_id: networkTransactionId };
    if (networkTransactionLinkId) {
      dadosTransacao.network_data.transaction_link_id = networkTransactionLinkId;
    }
  }
  if (referenciaId) dadosTransacao.reference = { id: String(referenciaId) };

  return { type: 'CREDENTIAL_ON_FILE', sub_type: 'recurring', transaction_data: dadosTransacao };
}

const BASE = 'https://api.mercadopago.com/v1';

export async function listarCartoesMercadoPago(customerId, accessToken) {
  const response = await fetch(`${BASE}/customers/${encodeURIComponent(customerId)}/cards`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  const data = await response.json();
  if (!response.ok || !Array.isArray(data)) {
    throw new Error(data?.message || 'Não foi possível consultar os cartões no Mercado Pago.');
  }
  return data;
}

export function resumirCartao(cartao, cartaoPrincipalId) {
  return {
    id: String(cartao.id),
    ultimos_digitos: cartao.last_four_digits || '••••',
    bandeira: cartao.payment_method?.name || cartao.payment_method?.id || 'Cartão',
    validade_mes: cartao.expiration_month || null,
    validade_ano: cartao.expiration_year || null,
    principal: String(cartao.id) === String(cartaoPrincipalId),
  };
}

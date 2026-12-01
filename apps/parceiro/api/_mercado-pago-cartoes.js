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

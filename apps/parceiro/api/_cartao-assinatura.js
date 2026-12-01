// Descobre o cartão associado a uma assinatura no Mercado Pago.
// O Mercado Pago associa o cartão de forma assíncrona: consulta algumas vezes antes de desistir.
import { listarCartoesMercadoPago } from './_mercado-pago-cartoes.js';
import { requisitarMercadoPago } from './_mercado-pago.js';

export async function obterCartaoDaAssinatura(preapprovalId, customerId, accessToken, dadosIniciais = {}, tentativas = 5, esperaMs = 1500) {
  let cardId = dadosIniciais.card_id || null;
  let dados = dadosIniciais;
  for (let i = 0; !cardId && i < tentativas; i += 1) {
    if (i > 0) await new Promise((resolver) => setTimeout(resolver, esperaMs));
    const consulta = await requisitarMercadoPago(`/preapproval/${encodeURIComponent(preapprovalId)}`, accessToken);
    if (consulta.ok) {
      dados = consulta.dados;
      cardId = dados?.card_id || null;
    }
  }
  if (!cardId) return { cardId: null, lastFour: null, brand: null };

  let cartao = null;
  if (customerId) {
    try {
      cartao = (await listarCartoesMercadoPago(customerId, accessToken))
        .find((item) => String(item.id) === String(cardId)) || null;
    } catch {
      cartao = null;
    }
  }
  return {
    cardId: String(cardId),
    lastFour: cartao?.last_four_digits || dados?.card?.last_four_digits || null,
    brand: cartao?.payment_method?.id || dados?.payment_method_id || null,
  };
}

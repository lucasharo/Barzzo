import { randomUUID } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import { aplicarCors, exigirGestorDaBarbearia } from './_seguranca.js';
import { extrairReferenciasDaRede, obterEmailPagadorMercadoPago, obterOuCriarClienteMercadoPago, requisitarMercadoPago } from './_mercado-pago.js';

export default async function handler(req, res) {
  if (aplicarCors(req, res)) return;

  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Método não permitido' });
  }

  try {
    const { barbearia_id, card_token, email, last_four, brand } = req.body || {};

    if (!barbearia_id || !card_token) {
      return res.status(400).json({ error: 'barbearia_id e card_token são obrigatórios' });
    }

    const mpAccessToken = process.env.MERCADO_PAGO_ACCESS_TOKEN;
    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL;
    const supabaseSecretKey = process.env.SUPABASE_CHAVE_SECRETA || process.env.SUPABASE_SERVICE_ROLE_KEY;

    if (!mpAccessToken || !supabaseUrl || !supabaseSecretKey) {
      return res.status(500).json({ error: 'Configuração de ambiente incompleta' });
    }

    const supabase = createClient(supabaseUrl, supabaseSecretKey);

    const usuario = await exigirGestorDaBarbearia(req, res, supabase, barbearia_id);
    if (!usuario) return;

    // 1. Obter dados da barbearia
    const { data: barbearia, error: errBarb } = await supabase
      .from('barbearias')
      .select('id, email, mercado_pago_customer_id, mercado_pago_card_id')
      .eq('id', barbearia_id)
      .single();

    if (errBarb || !barbearia) {
      return res.status(404).json({ error: 'Barbearia não encontrada' });
    }

    let customerId = barbearia.mercado_pago_customer_id;
    const emailPagador = obterEmailPagadorMercadoPago(barbearia.email || email || 'contato@barzzo.com.br', barbearia_id);

    const { data: assinaturaAtiva, error: erroAssinatura } = await supabase
      .from('assinaturas')
      .select('id, mercado_pago_subscription_id')
      .eq('barbearia_id', barbearia_id)
      .eq('status', 'ativa')
      .order('criado_em', { ascending: false })
      .limit(1)
      .maybeSingle();
    if (erroAssinatura) throw erroAssinatura;

    // Não confirma o cadastro até o cartão existir de fato no cofre do Mercado Pago.
    if (!customerId) {
      const cliente = await obterOuCriarClienteMercadoPago(mpAccessToken, emailPagador);
      if (!cliente.ok) {
        return res.status(502).json({ error: 'Não foi possível criar o cadastro seguro no Mercado Pago. Confira a configuração de teste e tente novamente.' });
      }
      customerId = cliente.id;
    }

    let currentCardIsReal = false;
    if (barbearia.mercado_pago_card_id) {
      const respCards = await fetch(`https://api.mercadopago.com/v1/customers/${customerId}/cards`, {
        headers: { Authorization: `Bearer ${mpAccessToken}` },
      });
      const cardsData = await respCards.json();
      if (!respCards.ok || !Array.isArray(cardsData)) {
        return res.status(502).json({ error: cardsData.message || 'Não foi possível confirmar o cartão principal atual.' });
      }
      currentCardIsReal = cardsData.some((card) => String(card.id) === String(barbearia.mercado_pago_card_id));
    }

    let referenciasValidacao = null;
    if (assinaturaAtiva && !currentCardIsReal) {
      const assinaturaId = assinaturaAtiva.mercado_pago_subscription_id || assinaturaAtiva.id;
      const validacao = await requisitarMercadoPago('/v1/payments', mpAccessToken, {
        method: 'POST',
        headers: {
          'X-Idempotency-Key': `BARZZO_CARD_UPDATE_${randomUUID()}`,
          'X-Card-Validation': 'card_validation',
          'X-Expand-Response-Nodes': 'gateway.reference',
        },
        body: JSON.stringify({
          transaction_amount: 0,
          token: card_token,
          payment_method_id: brand || 'visa',
          payer: { type: 'customer', id: customerId },
          point_of_interaction: {
            type: 'CREDENTIAL_ON_FILE',
            sub_type: 'recurring',
            transaction_data: {
              first_transaction: true,
              storage: 'store',
              transaction_initiator: 'customer',
              subscription_id: String(assinaturaId),
            },
          },
        }),
      });
      if (!validacao.ok || validacao.dados.status !== 'approved') {
        return res.status(502).json({ error: 'O Mercado Pago não validou o cartão para renovação automática.' });
      }
      referenciasValidacao = extrairReferenciasDaRede(validacao.dados);
    }

    const respCard = await fetch(`https://api.mercadopago.com/v1/customers/${customerId}/cards`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${mpAccessToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: card_token }),
    });
    const cardData = await respCard.json();
    if (!respCard.ok || !cardData.id) {
      return res.status(502).json({ error: cardData.message || 'O Mercado Pago não conseguiu salvar este cartão. Confira os dados e tente novamente.' });
    }

    const cardId = String(cardData.id);
    const finalLastFour = cardData.last_four_digits || last_four || null;
    const finalBrand = cardData.payment_method?.id || brand || 'Cartão';
    const firstCardIsPrimary = !currentCardIsReal;

    // 3. Atualizar registro da barbearia no Supabase
    const { error: errUpdate } = await supabase
      .from('barbearias')
      .update({
        mercado_pago_customer_id: customerId,
        ...(firstCardIsPrimary ? {
          mercado_pago_card_id: cardId,
          mercado_pago_card_last_four: finalLastFour,
          mercado_pago_card_brand: finalBrand,
          recorrencia_ativa: true,
        } : {}),
        atualizado_em: new Date().toISOString(),
      })
      .eq('id', barbearia_id);

    if (errUpdate) {
      throw new Error(`Erro ao salvar no banco: ${errUpdate.message}`);
    }

    if (assinaturaAtiva && referenciasValidacao) {
      const { error: erroRefs } = await supabase
        .from('assinaturas')
        .update({
          mercado_pago_subscription_id: assinaturaAtiva.mercado_pago_subscription_id || assinaturaAtiva.id,
          ...referenciasValidacao,
          mercado_pago_subscription_sequence: 0,
          atualizado_em: new Date().toISOString(),
        })
        .eq('id', assinaturaAtiva.id);
      if (erroRefs) throw new Error('Cartão salvo, mas não foi possível atualizar a referência de renovação.');
    }

    return res.status(200).json({
      sucesso: true,
      customer_id: customerId,
      card_id: cardId,
      last_four: finalLastFour,
      brand: finalBrand,
      principal: firstCardIsPrimary,
      recorrencia_ativa: firstCardIsPrimary,
    });
  } catch (err) {
    return res.status(500).json({ error: err.message || 'Erro ao salvar cartão para renovação automática' });
  }
}

import { createClient } from '@supabase/supabase-js';
import { aplicarCors, exigirGestorDaBarbearia } from './_seguranca.js';
import { criarTokenDeCartaoSalvo, ehEmailTesteLegado, obterEmailClienteMercadoPago, obterEmailPagadorMercadoPago, obterOuCriarClienteMercadoPago, requisitarMercadoPago } from './_mercado-pago.js';
import { listarCartoesMercadoPago } from './_mercado-pago-cartoes.js';

export default async function handler(req, res) {
  if (aplicarCors(req, res)) return;
  if (req.method !== 'POST') return res.status(405).json({ error: 'Método não permitido' });

  try {
    const { barbearia_id, card_token, email, last_four, brand } = req.body || {};
    if (!barbearia_id || !card_token) return res.status(400).json({ error: 'barbearia_id e card_token são obrigatórios.' });

    const accessToken = process.env.MERCADO_PAGO_ACCESS_TOKEN;
    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL;
    const serviceKey = process.env.SUPABASE_CHAVE_SECRETA || process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (!accessToken || !supabaseUrl || !serviceKey) return res.status(500).json({ error: 'Configuração de ambiente incompleta.' });

    const supabase = createClient(supabaseUrl, serviceKey);
    if (!await exigirGestorDaBarbearia(req, res, supabase, barbearia_id)) return;
    const { data: barbearia, error } = await supabase.from('barbearias')
      .select('id, email, mercado_pago_customer_id, mercado_pago_card_id')
      .eq('id', barbearia_id).single();
    if (error || !barbearia) return res.status(404).json({ error: 'Barbearia não encontrada.' });

    let customerId = barbearia.mercado_pago_customer_id;
    let emailClienteMP = customerId ? await obterEmailClienteMercadoPago(accessToken, customerId) : null;
    if (process.env.VERCEL_ENV !== 'production' && customerId && email && ehEmailTesteLegado(emailClienteMP)
      && email.trim().toLowerCase() !== emailClienteMP.trim().toLowerCase()) {
      const novoCliente = await obterOuCriarClienteMercadoPago(accessToken, email.trim());
      if (!novoCliente.ok || !novoCliente.id) return res.status(502).json({ error: 'Não foi possível recriar o cofre com o e-mail válido do comprador de teste.' });
      customerId = novoCliente.id;
      emailClienteMP = email.trim();
    }
    const emailInformado = process.env.VERCEL_ENV === 'production'
      ? barbearia.email || ''
      : emailClienteMP || email || barbearia.email || '';
    const emailPagador = obterEmailPagadorMercadoPago(emailInformado, barbearia_id);
    if (!emailPagador) return res.status(400).json({ error: 'Informe o e-mail do comprador de teste do Mercado Pago.' });

    if (!customerId) {
      const customer = await obterOuCriarClienteMercadoPago(accessToken, emailPagador);
      if (!customer.ok || !customer.id) return res.status(502).json({ error: 'Não foi possível criar o cofre seguro do Mercado Pago.' });
      customerId = customer.id;
    }

    const existingCards = await listarCartoesMercadoPago(customerId, accessToken);
    const currentCardIsReal = existingCards.some((card) => String(card.id) === String(barbearia.mercado_pago_card_id));

    const saved = await requisitarMercadoPago(`/v1/customers/${encodeURIComponent(customerId)}/cards`, accessToken, {
      method: 'POST', body: JSON.stringify({ token: card_token }),
    });
    if (!saved.ok || !saved.dados?.id) {
      return res.status(502).json({ error: 'O Mercado Pago não conseguiu salvar esse cartão. Confira os dados e tente novamente.' });
    }

    const cardId = String(saved.dados.id);
    const lastFour = saved.dados.last_four_digits || last_four || null;
    const cardBrand = saved.dados.payment_method?.id || brand || 'Cartão';
    const { data: assinatura } = await supabase.from('assinaturas')
      .select('id, mercado_pago_subscription_id').eq('barbearia_id', barbearia_id).eq('status', 'ativa')
      .order('criado_em', { ascending: false }).limit(1).maybeSingle();

    const firstCardIsPrimary = !currentCardIsReal;
    if (firstCardIsPrimary && assinatura?.mercado_pago_subscription_id) {
      const token = await criarTokenDeCartaoSalvo(accessToken, cardId);
      if (!token.ok || !token.dados?.id) return res.status(502).json({ error: 'Cartão salvo, mas não foi possível vinculá-lo à assinatura.' });
      const updated = await requisitarMercadoPago(`/preapproval/${encodeURIComponent(assinatura.mercado_pago_subscription_id)}`, accessToken, {
        method: 'PUT', body: JSON.stringify({ card_token_id: token.dados.id }),
      });
      if (!updated.ok) return res.status(502).json({ error: 'Cartão salvo, mas o Mercado Pago não conseguiu vinculá-lo à renovação.' });
    }

    const { error: updateError } = await supabase.from('barbearias').update({
      mercado_pago_customer_id: customerId,
      ...(firstCardIsPrimary ? {
        mercado_pago_card_id: cardId,
        mercado_pago_card_last_four: lastFour,
        mercado_pago_card_brand: cardBrand,
        recorrencia_ativa: Boolean(assinatura?.mercado_pago_subscription_id),
      } : {}),
      atualizado_em: new Date().toISOString(),
    }).eq('id', barbearia_id);
    if (updateError) throw new Error('Não foi possível atualizar os cartões da barbearia.');

    return res.status(200).json({
      sucesso: true,
      customer_id: customerId,
      card_id: cardId,
      last_four: lastFour,
      brand: cardBrand,
      principal: firstCardIsPrimary,
      recorrencia_ativa: Boolean(assinatura?.mercado_pago_subscription_id),
    });
  } catch (err) {
    console.error('[Mercado Pago] Falha ao salvar cartão:', err?.message || 'Erro inesperado');
    return res.status(500).json({ error: 'Erro ao salvar cartão para a assinatura.' });
  }
}

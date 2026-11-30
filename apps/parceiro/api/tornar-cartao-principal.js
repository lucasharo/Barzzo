import { randomUUID } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import { aplicarCors, exigirGestorDaBarbearia } from './_seguranca.js';
import { listarCartoesMercadoPago } from './_mercado-pago-cartoes.js';
import { criarTokenDeCartaoSalvo, extrairReferenciasDaRede, requisitarMercadoPago } from './_mercado-pago.js';

export default async function handler(req, res) {
  if (aplicarCors(req, res)) return;
  if (req.method !== 'POST') return res.status(405).json({ error: 'Método não permitido' });

  try {
    const { barbearia_id: barbeariaId, card_id: cardId } = req.body || {};
    if (!barbeariaId || !cardId) return res.status(400).json({ error: 'barbearia_id e card_id são obrigatórios' });

    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL;
    const supabaseSecretKey = process.env.SUPABASE_CHAVE_SECRETA || process.env.SUPABASE_SERVICE_ROLE_KEY;
    const mpAccessToken = process.env.MERCADO_PAGO_ACCESS_TOKEN;
    if (!supabaseUrl || !supabaseSecretKey || !mpAccessToken) return res.status(500).json({ error: 'Configuração de ambiente incompleta' });

    const supabase = createClient(supabaseUrl, supabaseSecretKey);
    if (!await exigirGestorDaBarbearia(req, res, supabase, barbeariaId)) return;
    const { data: barbearia, error: errorBarbearia } = await supabase.from('barbearias')
      .select('mercado_pago_customer_id').eq('id', barbeariaId).single();
    if (errorBarbearia || !barbearia) return res.status(404).json({ error: 'Barbearia não encontrada' });
    if (!barbearia.mercado_pago_customer_id) return res.status(409).json({ error: 'Cadastre novamente o cartão antes de selecioná-lo.' });

    const cartoes = await listarCartoesMercadoPago(barbearia.mercado_pago_customer_id, mpAccessToken);
    const cartao = cartoes.find((item) => String(item.id) === String(cardId));
    if (!cartao) return res.status(404).json({ error: 'Esse cartão não está mais salvo no Mercado Pago.' });

    const { data: assinaturaAtiva, error: erroAssinatura } = await supabase.from('assinaturas')
      .select('id, mercado_pago_subscription_id')
      .eq('barbearia_id', barbeariaId)
      .eq('status', 'ativa')
      .order('criado_em', { ascending: false })
      .limit(1)
      .maybeSingle();
    if (erroAssinatura) throw erroAssinatura;

    let referenciasValidacao = null;
    if (assinaturaAtiva) {
      const assinaturaId = assinaturaAtiva.mercado_pago_subscription_id || assinaturaAtiva.id;
      const token = await criarTokenDeCartaoSalvo(mpAccessToken, cartao.id);
      if (!token.ok || !token.dados.id) return res.status(502).json({ error: 'Não foi possível validar o cartão para renovação automática.' });
      const validacao = await requisitarMercadoPago('/v1/payments', mpAccessToken, {
        method: 'POST',
        headers: {
          'X-Idempotency-Key': `BARZZO_PRIMARY_CARD_${randomUUID()}`,
          'X-Card-Validation': 'card_validation',
          'X-Expand-Response-Nodes': 'gateway.reference',
        },
        body: JSON.stringify({
          transaction_amount: 0,
          token: token.dados.id,
          payment_method_id: cartao.payment_method?.id || 'visa',
          payer: { type: 'customer', id: barbearia.mercado_pago_customer_id },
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

    const { error } = await supabase.from('barbearias').update({
      mercado_pago_card_id: String(cartao.id),
      mercado_pago_card_last_four: cartao.last_four_digits || null,
      mercado_pago_card_brand: cartao.payment_method?.id || cartao.payment_method?.name || 'Cartão',
      recorrencia_ativa: true,
      atualizado_em: new Date().toISOString(),
    }).eq('id', barbeariaId);
    if (error) throw new Error(`Não foi possível definir o cartão principal: ${error.message}`);

    if (assinaturaAtiva && referenciasValidacao) {
      const { error: erroRefs } = await supabase.from('assinaturas').update({
        mercado_pago_subscription_id: assinaturaAtiva.mercado_pago_subscription_id || assinaturaAtiva.id,
        ...referenciasValidacao,
        mercado_pago_subscription_sequence: 0,
        atualizado_em: new Date().toISOString(),
      }).eq('id', assinaturaAtiva.id);
      if (erroRefs) throw new Error('Cartão definido como principal, mas a referência de renovação não foi atualizada.');
    }

    return res.status(200).json({ sucesso: true });
  } catch (error) {
    return res.status(502).json({ error: error.message || 'Não foi possível definir o cartão principal.' });
  }
}

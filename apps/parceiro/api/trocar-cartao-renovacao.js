import { createClient } from '@supabase/supabase-js';
import { aplicarCors, exigirGestorDaBarbearia } from './_seguranca.js';
import { requisitarMercadoPago, sanitizarRespostaMercadoPago } from './_mercado-pago.js';
import { obterCartaoDaAssinatura } from './_cartao-assinatura.js';

// Troca o cartão que renova a assinatura atual, sem cobrança: PUT /preapproval/{id} com card_token_id.
export default async function handler(req, res) {
  if (aplicarCors(req, res)) return;
  if (req.method !== 'POST') return res.status(405).json({ error: 'Método não permitido' });

  try {
    const { barbearia_id, card_token, payment_method_id } = req.body || {};
    if (!barbearia_id || !card_token) {
      return res.status(400).json({ error: 'Informe os dados do novo cartão.' });
    }

    const mpAccessToken = process.env.MERCADO_PAGO_ACCESS_TOKEN;
    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const supabaseSecretKey = process.env.SUPABASE_CHAVE_SECRETA;
    if (!mpAccessToken || !supabaseUrl || !supabaseSecretKey) {
      return res.status(500).json({ error: 'Configuração do serviço de assinatura incompleta.' });
    }

    const supabase = createClient(supabaseUrl, supabaseSecretKey);
    const usuario = await exigirGestorDaBarbearia(req, res, supabase, barbearia_id);
    if (!usuario) return;

    const { data: barbearia, error: erroBarbearia } = await supabase.from('barbearias')
      .select('id, mercado_pago_customer_id').eq('id', barbearia_id).single();
    if (erroBarbearia || !barbearia) return res.status(404).json({ error: 'Barbearia não encontrada.' });

    const { data: assinatura, error: erroAssinatura } = await supabase.from('assinaturas')
      .select('id, mercado_pago_subscription_id')
      .eq('barbearia_id', barbearia_id).eq('status', 'ativa').is('data_cancelamento', null)
      .not('mercado_pago_subscription_id', 'is', null)
      .order('criado_em', { ascending: false }).limit(1).maybeSingle();
    if (erroAssinatura) throw new Error('Não foi possível consultar a assinatura.');
    if (!assinatura) {
      return res.status(404).json({ error: 'Não há renovação automática ativa para trocar o cartão.' });
    }

    const troca = await requisitarMercadoPago(
      `/preapproval/${encodeURIComponent(assinatura.mercado_pago_subscription_id)}`,
      mpAccessToken,
      { method: 'PUT', body: JSON.stringify({ card_token_id: card_token }) },
    );
    if (!troca.ok) {
      console.error('[Troca de cartão] recusada', JSON.stringify({ status_http: troca.status, resposta: sanitizarRespostaMercadoPago(troca.dados) }));
      return res.status(502).json({ error: 'O Mercado Pago não conseguiu atualizar o cartão da renovação. Confira os dados e tente novamente.' });
    }

    const cartao = await obterCartaoDaAssinatura(
      assinatura.mercado_pago_subscription_id,
      barbearia.mercado_pago_customer_id,
      mpAccessToken,
      troca.dados,
    );
    if (!cartao.cardId) {
      return res.status(502).json({ error: 'O Mercado Pago aceitou a troca, mas ainda não retornou o cartão. Tente novamente em instantes.' });
    }

    const { error: erroAtualizacao } = await supabase.from('barbearias').update({
      mercado_pago_card_id: cartao.cardId,
      mercado_pago_card_last_four: cartao.lastFour,
      mercado_pago_card_brand: cartao.brand || payment_method_id || null,
      atualizado_em: new Date().toISOString(),
    }).eq('id', barbearia_id);
    if (erroAtualizacao) throw new Error('Falha ao registrar o novo cartão.');

    await supabase.from('logs_auditoria').insert({
      usuario_id: usuario.id,
      barbearia_id,
      acao: 'trocar_cartao_renovacao',
      entidade: 'assinaturas',
      entidade_id: assinatura.id,
      dados_novos: { mercado_pago_subscription_id: assinatura.mercado_pago_subscription_id, final: cartao.lastFour },
    });

    return res.status(200).json({
      sucesso: true,
      cartao: { final: cartao.lastFour, bandeira: cartao.brand },
    });
  } catch (err) {
    console.error('[Troca de cartão]', err?.message || 'Erro inesperado');
    return res.status(500).json({ error: 'Não foi possível trocar o cartão da renovação.' });
  }
}

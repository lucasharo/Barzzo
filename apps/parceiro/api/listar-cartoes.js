import { createClient } from '@supabase/supabase-js';
import { aplicarCors, exigirGestorDaBarbearia } from './_seguranca.js';
import { obterEmailPagadorMercadoPago } from './_mercado-pago.js';
import { listarCartoesMercadoPago, resumirCartao } from './_mercado-pago-cartoes.js';

export default async function handler(req, res) {
  if (aplicarCors(req, res)) return;
  if (req.method !== 'GET') return res.status(405).json({ error: 'Método não permitido' });

  try {
    const barbeariaId = String(req.query?.barbearia_id || '');
    if (!barbeariaId) return res.status(400).json({ error: 'barbearia_id é obrigatório' });

    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL;
    const supabaseSecretKey = process.env.SUPABASE_CHAVE_SECRETA || process.env.SUPABASE_SERVICE_ROLE_KEY;
    const mpAccessToken = process.env.MERCADO_PAGO_ACCESS_TOKEN;
    if (!supabaseUrl || !supabaseSecretKey || !mpAccessToken) {
      return res.status(500).json({ error: 'Configuração de ambiente incompleta' });
    }

    const supabase = createClient(supabaseUrl, supabaseSecretKey);
    if (!await exigirGestorDaBarbearia(req, res, supabase, barbeariaId)) return;
    const { data: barbearia, error } = await supabase.from('barbearias')
      .select('email, mercado_pago_customer_id, mercado_pago_card_id')
      .eq('id', barbeariaId).single();
    if (error || !barbearia) return res.status(404).json({ error: 'Barbearia não encontrada' });
    const emailPagador = obterEmailPagadorMercadoPago(barbearia.email, barbeariaId);

    if (!barbearia.mercado_pago_customer_id) {
      return res.status(200).json({
        cartoes: [],
        cartao_legado_invalido: Boolean(barbearia.mercado_pago_card_id),
        email_pagador: emailPagador,
      });
    }

    const cartoes = await listarCartoesMercadoPago(barbearia.mercado_pago_customer_id, mpAccessToken);
    return res.status(200).json({
      cartoes: cartoes.map((cartao) => resumirCartao(cartao, barbearia.mercado_pago_card_id)),
      cartao_legado_invalido: Boolean(barbearia.mercado_pago_card_id)
        && !cartoes.some((cartao) => String(cartao.id) === String(barbearia.mercado_pago_card_id)),
      email_pagador: emailPagador,
    });
  } catch (error) {
    return res.status(502).json({ error: error.message || 'Não foi possível carregar os cartões.' });
  }
}

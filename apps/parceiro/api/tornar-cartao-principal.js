import { createClient } from '@supabase/supabase-js';
import { aplicarCors, exigirGestorDaBarbearia } from './_seguranca.js';
import { listarCartoesMercadoPago } from './_mercado-pago-cartoes.js';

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

    const { error } = await supabase.from('barbearias').update({
      mercado_pago_card_id: String(cartao.id),
      mercado_pago_card_last_four: cartao.last_four_digits || null,
      mercado_pago_card_brand: cartao.payment_method?.id || cartao.payment_method?.name || 'Cartão',
      recorrencia_ativa: true,
      atualizado_em: new Date().toISOString(),
    }).eq('id', barbeariaId);
    if (error) throw new Error(`Não foi possível definir o cartão principal: ${error.message}`);

    return res.status(200).json({ sucesso: true });
  } catch (error) {
    return res.status(502).json({ error: error.message || 'Não foi possível definir o cartão principal.' });
  }
}

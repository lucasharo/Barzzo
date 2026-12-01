// Endereço antigo do webhook: apenas repassa a notificação à Edge Function do Supabase.
export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Método não permitido' });

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL;
  if (!url) return res.status(500).json({ error: 'Configuração de ambiente incompleta.' });
  const consulta = new URLSearchParams(req.query || {}).toString();
  const cabecalhos = { 'Content-Type': 'application/json' };
  for (const nome of ['x-signature', 'x-request-id']) {
    if (req.headers[nome]) cabecalhos[nome] = String(req.headers[nome]);
  }
  // Ações internas não passam por este endereço público.
  const { acao: _acao, ...corpo } = req.body || {};

  try {
    const resposta = await fetch(`${url}/functions/v1/mercadopago-webhook${consulta ? `?${consulta}` : ''}`, {
      method: 'POST', headers: cabecalhos, body: JSON.stringify(corpo),
    });
    return res.status(resposta.status).json(await resposta.json().catch(() => ({})));
  } catch (erro) {
    console.error('[Webhook Mercado Pago]', erro?.message || 'Erro inesperado');
    return res.status(502).json({ error: 'Não foi possível repassar a notificação.' });
  }
}

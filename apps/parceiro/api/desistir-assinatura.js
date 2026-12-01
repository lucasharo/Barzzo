import { aplicarCors, exigirGestorDaBarbearia } from './_seguranca.js';
import { createClient } from '@supabase/supabase-js';
import { desistirAssinatura } from './_conciliacao.js';

// Arrependimento (CDC, art. 49): até 7 dias da contratação, com devolução integral.
export default async function handler(req, res) {
  if (aplicarCors(req, res)) return;
  if (req.method !== 'POST') return res.status(405).json({ error: 'Método não permitido' });

  try {
    const { barbearia_id } = req.body || {};
    if (!barbearia_id) return res.status(400).json({ error: 'barbearia_id é obrigatório' });

    const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_CHAVE_SECRETA);
    const usuario = await exigirGestorDaBarbearia(req, res, supabase, barbearia_id);
    if (!usuario) return;

    const resultado = await desistirAssinatura(barbearia_id);
    if (!resultado.ok && resultado.motivo === 'sem_assinatura') {
      return res.status(404).json({ error: 'Não há assinatura para desistir.' });
    }
    if (!resultado.ok) {
      return res.status(409).json({ error: 'O prazo de 7 dias para desistir já passou. Use Cancelar renovação.' });
    }
    return res.status(200).json({
      sucesso: true,
      reembolsos: resultado.reembolsos,
      mensagem: resultado.reembolsos > 0
        ? 'Assinatura cancelada e valor devolvido. O acesso foi encerrado.'
        : 'Assinatura cancelada. O acesso foi encerrado.',
    });
  } catch (error) {
    console.error('[Desistência] Falha:', error?.message || 'Erro inesperado');
    return res.status(502).json({ error: error?.message || 'Não foi possível concluir a desistência. Tente novamente.' });
  }
}

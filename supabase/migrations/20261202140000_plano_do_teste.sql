-- Plano escolhido pela barbearia para o teste de 30 dias (antes do cadastro).
-- Só registra a escolha; a cobrança continua seguindo a tabela de assinaturas.
ALTER TABLE public.barbearias
  ADD COLUMN IF NOT EXISTS plano_trial_id uuid REFERENCES public.planos(id) ON DELETE SET NULL;

COMMENT ON COLUMN public.barbearias.plano_trial_id IS
  'Plano escolhido para o teste gratuito de 30 dias. Nulo em barbearias antigas (tratadas como Pro).';

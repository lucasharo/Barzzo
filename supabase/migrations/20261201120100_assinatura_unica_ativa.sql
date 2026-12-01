-- Task 14, Etapa 1. Autorizada pelo PO em 2026-12-01.
-- Mantém só a assinatura ativa criada por último em cada barbearia, marca as demais
-- como canceladas (nenhuma linha é apagada) e passa a impedir duplicidade.

WITH ordenadas AS (
    SELECT id, row_number() OVER (PARTITION BY barbearia_id ORDER BY criado_em DESC, id DESC) AS posicao
    FROM public.assinaturas
    WHERE status = 'ativa'
)
UPDATE public.assinaturas a
SET status = 'cancelada',
    data_cancelamento = timezone('utc'::text, now()),
    atualizado_em = timezone('utc'::text, now())
FROM ordenadas o
WHERE o.id = a.id AND o.posicao > 1;

CREATE UNIQUE INDEX IF NOT EXISTS uq_assinatura_ativa_por_barbearia
    ON public.assinaturas (barbearia_id)
    WHERE status = 'ativa';

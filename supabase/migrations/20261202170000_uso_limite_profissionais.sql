-- Uso do limite de profissionais, para a tela de Equipe mostrar "3 de 5" e travar o botão.
-- Mesma contagem do gatilho validar_limite_profissionais: rede inteira (matriz + filiais),
-- profissionais ativos, a mesma pessoa em duas unidades conta uma vez.

CREATE OR REPLACE FUNCTION public.uso_limite_profissionais(p_barbearia_id uuid)
RETURNS TABLE (plano text, limite integer, ativos integer)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_raiz uuid;
BEGIN
    IF NOT (
        public.eh_service_role()
        OR COALESCE(public.eh_admin(), false)
        OR EXISTS (
            SELECT 1 FROM public.membros_barbearia m
            WHERE m.barbearia_id = p_barbearia_id AND m.usuario_id = auth.uid() AND m.ativo = true
        )
    ) THEN
        RAISE EXCEPTION 'Você não tem acesso a esta barbearia.';
    END IF;

    SELECT COALESCE(b.matriz_id, b.id) INTO v_raiz FROM public.barbearias b WHERE b.id = p_barbearia_id;

    RETURN QUERY
    SELECT
        p.nome,
        p.limite_profissionais,
        (SELECT COUNT(DISTINCT COALESCE(pr.usuario_id::text, pr.id::text))::integer
         FROM public.profissionais pr
         JOIN public.barbearias b ON b.id = pr.barbearia_id
         WHERE COALESCE(b.matriz_id, b.id) = v_raiz AND pr.ativo = true)
    FROM public.calcular_situacao_assinatura(p_barbearia_id) s
    JOIN public.planos p ON p.id = s.plano_id;
END;
$$;

REVOKE ALL ON FUNCTION public.uso_limite_profissionais(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.uso_limite_profissionais(uuid) TO authenticated, service_role;

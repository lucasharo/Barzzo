-- Impede CPFs repetidos entre barbearias sem expor a consulta de titularidade.
CREATE UNIQUE INDEX IF NOT EXISTS uq_barbearias_documento_cpf
    ON public.barbearias (
        (regexp_replace(COALESCE(documento, ''), '[^0-9]', '', 'g'))
    )
    WHERE length(regexp_replace(COALESCE(documento, ''), '[^0-9]', '', 'g')) = 11;

-- Mantém a RPC legada e adiciona uma versão que persiste o documento do onboarding.
-- Se o CPF já existir, a violação do índice desfaz a criação inteira da barbearia.
CREATE OR REPLACE FUNCTION public.criar_barbearia_com_dono(
    p_nome TEXT,
    p_slug TEXT,
    p_telefone TEXT,
    p_email TEXT,
    p_endereco TEXT,
    p_bairro TEXT,
    p_cidade TEXT,
    p_estado TEXT,
    p_cep TEXT,
    p_documento TEXT
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_barbearia_id UUID;
BEGIN
    IF auth.uid() IS NULL THEN
        RAISE EXCEPTION 'Usuário não autenticado.';
    END IF;

    v_barbearia_id := public.criar_barbearia_com_dono(
        p_nome,
        p_slug,
        p_telefone,
        p_email,
        p_endereco,
        p_bairro,
        p_cidade,
        p_estado,
        p_cep
    );

    UPDATE public.barbearias
    SET documento = NULLIF(BTRIM(p_documento), '')
    WHERE id = v_barbearia_id;

    RETURN v_barbearia_id;
END;
$$;

GRANT EXECUTE ON FUNCTION public.criar_barbearia_com_dono(
    TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT
) TO authenticated, service_role;

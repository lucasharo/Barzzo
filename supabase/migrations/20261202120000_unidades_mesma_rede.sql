-- Regra de rede: quem já é dono de uma barbearia não abre outra independente (com novo trial).
-- Unidade nova do mesmo dono é filial (criar_filial), herda a assinatura da matriz e é
-- gerenciada em conjunto. Casos já existentes são ajustados pelo Admin, com auditoria.

-- ============================================================================
-- 1. Onboarding: bloqueia segunda barbearia independente para o mesmo dono
-- ============================================================================

CREATE OR REPLACE FUNCTION public.criar_barbearia_com_dono(
    p_nome TEXT,
    p_slug TEXT,
    p_telefone TEXT DEFAULT NULL,
    p_email TEXT DEFAULT NULL,
    p_endereco TEXT DEFAULT NULL,
    p_bairro TEXT DEFAULT NULL,
    p_cidade TEXT DEFAULT NULL,
    p_estado TEXT DEFAULT NULL,
    p_cep TEXT DEFAULT NULL
)
RETURNS UUID AS $$
DECLARE
    v_barbearia_id UUID;
    v_nome_dono TEXT;
    v_email_dono TEXT;
    v_telefone_dono TEXT;
    v_foto_dono TEXT;
BEGIN
    IF auth.uid() IS NULL THEN
        RAISE EXCEPTION 'Usuário não autenticado.';
    END IF;

    IF EXISTS (
        SELECT 1 FROM public.membros_barbearia m
        WHERE m.usuario_id = auth.uid() AND m.papel = 'dono' AND m.ativo = true
    ) THEN
        RAISE EXCEPTION 'Você já possui uma barbearia. Novas unidades são cadastradas como filiais em Unidades da Rede.';
    END IF;

    SELECT COALESCE(u.nome, (auth.jwt() -> 'user_metadata' ->> 'nome'), 'Dono'),
           COALESCE(u.email, (auth.jwt() ->> 'email'), p_email),
           COALESCE(u.telefone, (auth.jwt() -> 'user_metadata' ->> 'telefone'), p_telefone),
           u.foto_url
    INTO v_nome_dono, v_email_dono, v_telefone_dono, v_foto_dono
    FROM public.usuarios u
    WHERE u.id = auth.uid();

    IF v_nome_dono IS NULL OR TRIM(v_nome_dono) = '' THEN
        v_nome_dono := 'Dono';
    END IF;

    -- Inserir barbearia com trial de 30 dias
    INSERT INTO public.barbearias (
        nome, slug, telefone, email, endereco, bairro, cidade, estado, cep,
        status_assinatura, trial_inicio, trial_fim, onboarding_concluido
    )
    VALUES (
        p_nome, p_slug, p_telefone, p_email, p_endereco, p_bairro, p_cidade, p_estado, p_cep,
        'trial', timezone('utc'::text, now()), timezone('utc'::text, now()) + interval '30 days', false
    )
    RETURNING id INTO v_barbearia_id;

    INSERT INTO public.membros_barbearia (barbearia_id, usuario_id, papel, ativo)
    VALUES (v_barbearia_id, auth.uid(), 'dono', true);

    INSERT INTO public.profissionais (
        barbearia_id, usuario_id, nome, email, telefone, foto_url, ativo
    )
    VALUES (
        v_barbearia_id, auth.uid(), v_nome_dono, v_email_dono, v_telefone_dono, v_foto_dono, true
    );

    RETURN v_barbearia_id;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp;

-- ============================================================================
-- 2. Admin: vincular / desvincular unidade já existente (com auditoria)
-- ============================================================================

CREATE OR REPLACE FUNCTION public.vincular_filial_admin(p_filial_id uuid, p_matriz_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_filial public.barbearias%ROWTYPE;
    v_matriz public.barbearias%ROWTYPE;
BEGIN
    IF NOT COALESCE(public.eh_admin(), false) THEN
        RAISE EXCEPTION 'Acesso restrito ao Admin do Barzzo.';
    END IF;

    IF p_filial_id = p_matriz_id THEN
        RAISE EXCEPTION 'A unidade não pode ser filial de si mesma.';
    END IF;

    SELECT * INTO v_matriz FROM public.barbearias WHERE id = p_matriz_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Matriz não encontrada.';
    END IF;

    SELECT * INTO v_filial FROM public.barbearias WHERE id = p_filial_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Barbearia não encontrada.';
    END IF;

    IF v_matriz.matriz_id IS NOT NULL THEN
        RAISE EXCEPTION 'A matriz escolhida já é filial de outra unidade.';
    END IF;
    IF v_filial.matriz_id IS NOT NULL THEN
        RAISE EXCEPTION 'Esta barbearia já é filial de uma rede.';
    END IF;
    IF EXISTS (SELECT 1 FROM public.barbearias b WHERE b.matriz_id = p_filial_id) THEN
        RAISE EXCEPTION 'Esta barbearia já é matriz de outras unidades e não pode virar filial.';
    END IF;

    -- Mesmo dono: evita juntar numa rede estabelecimentos de pessoas diferentes.
    IF NOT EXISTS (
        SELECT 1
        FROM public.membros_barbearia a
        JOIN public.membros_barbearia b ON b.usuario_id = a.usuario_id
        WHERE a.barbearia_id = p_matriz_id AND a.papel = 'dono' AND a.ativo = true
          AND b.barbearia_id = p_filial_id AND b.papel = 'dono' AND b.ativo = true
    ) THEN
        RAISE EXCEPTION 'As duas unidades precisam ter o mesmo dono.';
    END IF;

    -- A filial passa a seguir a assinatura da matriz (trial, plano e suspensão).
    UPDATE public.barbearias
    SET matriz_id = p_matriz_id,
        status_assinatura = v_matriz.status_assinatura,
        trial_inicio = v_matriz.trial_inicio,
        trial_fim = v_matriz.trial_fim
    WHERE id = p_filial_id;

    INSERT INTO public.logs_auditoria (usuario_id, barbearia_id, acao, entidade, entidade_id, dados_antigos, dados_novos)
    VALUES (
        auth.uid(), p_filial_id, 'vincular_filial', 'barbearias', p_filial_id,
        jsonb_build_object('matriz_id', NULL, 'status_assinatura', v_filial.status_assinatura, 'trial_fim', v_filial.trial_fim),
        jsonb_build_object('matriz_id', p_matriz_id)
    );
END;
$$;

CREATE OR REPLACE FUNCTION public.desvincular_filial_admin(p_filial_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_matriz_id uuid;
BEGIN
    IF NOT COALESCE(public.eh_admin(), false) THEN
        RAISE EXCEPTION 'Acesso restrito ao Admin do Barzzo.';
    END IF;

    SELECT matriz_id INTO v_matriz_id FROM public.barbearias WHERE id = p_filial_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Barbearia não encontrada.';
    END IF;
    IF v_matriz_id IS NULL THEN
        RAISE EXCEPTION 'Esta barbearia não é filial.';
    END IF;

    -- Mantém a situação herdada; a barbearia volta a ser independente.
    UPDATE public.barbearias SET matriz_id = NULL WHERE id = p_filial_id;

    INSERT INTO public.logs_auditoria (usuario_id, barbearia_id, acao, entidade, entidade_id, dados_antigos, dados_novos)
    VALUES (
        auth.uid(), p_filial_id, 'desvincular_filial', 'barbearias', p_filial_id,
        jsonb_build_object('matriz_id', v_matriz_id), jsonb_build_object('matriz_id', NULL)
    );
END;
$$;

REVOKE ALL ON FUNCTION public.vincular_filial_admin(uuid, uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.desvincular_filial_admin(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.vincular_filial_admin(uuid, uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.desvincular_filial_admin(uuid) TO authenticated, service_role;

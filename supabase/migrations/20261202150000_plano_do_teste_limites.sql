-- O teste gratuito funciona como a assinatura: usa o plano escolhido no cadastro
-- (barbearias.plano_trial_id), com os mesmos limites de profissionais e filiais.
-- Barbearias antigas, sem plano escolhido, continuam com os limites do Pro.

CREATE OR REPLACE FUNCTION public.calcular_situacao_assinatura(p_barbearia_id uuid)
RETURNS TABLE (situacao text, acesso_ate timestamptz, plano_id uuid)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_unidade public.barbearias%ROWTYPE;
    v_matriz public.barbearias%ROWTYPE;
    v_ass public.assinaturas%ROWTYPE;
    v_agendada public.assinaturas%ROWTYPE;
    v_tolerancia CONSTANT interval := interval '7 days';
BEGIN
    SELECT * INTO v_unidade FROM public.barbearias b WHERE b.id = p_barbearia_id;
    IF NOT FOUND THEN
        RETURN QUERY SELECT 'bloqueada'::text, NULL::timestamptz, NULL::uuid;
        RETURN;
    END IF;

    SELECT * INTO v_matriz FROM public.barbearias b
    WHERE b.id = COALESCE(v_unidade.matriz_id, v_unidade.id);

    IF v_unidade.status_assinatura = 'suspensa' OR v_matriz.status_assinatura = 'suspensa' THEN
        RETURN QUERY SELECT 'suspensa'::text, NULL::timestamptz, NULL::uuid;
        RETURN;
    END IF;

    SELECT * INTO v_ass FROM public.assinaturas a
    WHERE a.barbearia_id = v_matriz.id AND a.status IN ('ativa', 'vencida')
    ORDER BY (a.status = 'ativa') DESC, a.criado_em DESC
    LIMIT 1;

    IF v_ass.status = 'ativa' AND v_ass.data_fim > now() THEN
        RETURN QUERY SELECT 'ativa'::text, v_ass.data_fim, v_ass.plano_id;
        RETURN;
    END IF;

    -- O teste funciona como a assinatura: usa os limites do plano escolhido no cadastro (Pro nas barbearias antigas).
    IF v_matriz.trial_fim > now() THEN
        RETURN QUERY SELECT 'teste'::text, v_matriz.trial_fim,
            COALESCE(v_matriz.plano_trial_id, (SELECT p.id FROM public.planos p WHERE p.identificador = 'pro'));
        RETURN;
    END IF;

    IF v_ass.carencia_ate > now() THEN
        RETURN QUERY SELECT 'tolerancia'::text, v_ass.carencia_ate, v_ass.plano_id;
        RETURN;
    END IF;

    -- Renovação no cartão recusada ou ainda não confirmada: até 7 dias.
    IF v_ass.status = 'ativa'
       AND COALESCE(v_matriz.recorrencia_ativa, false)
       AND v_ass.mercado_pago_subscription_id IS NOT NULL
       AND v_ass.data_cancelamento IS NULL
       AND v_ass.data_fim + v_tolerancia > now() THEN
        RETURN QUERY SELECT 'tolerancia'::text, v_ass.data_fim + v_tolerancia, v_ass.plano_id;
        RETURN;
    END IF;

    -- Primeira cobrança no cartão ao fim do teste: mesma tolerância.
    SELECT * INTO v_agendada FROM public.assinaturas a
    WHERE a.barbearia_id = v_matriz.id AND a.status = 'agendada'
      AND a.mercado_pago_subscription_id IS NOT NULL
      AND a.data_cancelamento IS NULL
    ORDER BY a.criado_em DESC
    LIMIT 1;

    IF FOUND AND GREATEST(v_matriz.trial_fim, v_agendada.data_inicio) + v_tolerancia > now() THEN
        RETURN QUERY SELECT 'tolerancia'::text, GREATEST(v_matriz.trial_fim, v_agendada.data_inicio) + v_tolerancia, v_agendada.plano_id;
        RETURN;
    END IF;

    RETURN QUERY SELECT 'bloqueada'::text, NULL::timestamptz, NULL::uuid;
END;
$$;

CREATE OR REPLACE FUNCTION public.criar_filial(
    p_matriz_id uuid,
    p_nome text,
    p_slug text,
    p_telefone text DEFAULT NULL,
    p_email text DEFAULT NULL,
    p_endereco text DEFAULT NULL,
    p_bairro text DEFAULT NULL,
    p_cidade text DEFAULT NULL,
    p_estado text DEFAULT NULL,
    p_cep text DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_matriz public.barbearias%ROWTYPE;
    v_plano public.planos%ROWTYPE;
    v_total_filiais INTEGER;
    v_filial_id UUID;
    v_nome_dono TEXT;
    v_email_dono TEXT;
    v_telefone_dono TEXT;
    v_foto_dono TEXT;
BEGIN
    IF auth.uid() IS NULL THEN
        RAISE EXCEPTION 'Usuário não autenticado.';
    END IF;

    -- Trava a matriz: duas criações simultâneas não ultrapassam o limite do plano.
    SELECT * INTO v_matriz FROM public.barbearias WHERE id = p_matriz_id FOR UPDATE;
    IF NOT FOUND OR v_matriz.matriz_id IS NOT NULL THEN
        RAISE EXCEPTION 'Matriz inválida.';
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM public.membros_barbearia m
        WHERE m.barbearia_id = p_matriz_id
          AND m.usuario_id = auth.uid()
          AND m.papel = 'dono'
          AND m.ativo = true
    ) THEN
        RAISE EXCEPTION 'Somente o dono da matriz pode cadastrar filiais.';
    END IF;

    SELECT p.* INTO v_plano
    FROM public.assinaturas a
    JOIN public.planos p ON p.id = a.plano_id
    WHERE a.barbearia_id = p_matriz_id
      AND a.status = 'ativa'
      AND a.data_fim > timezone('utc'::text, now())
    ORDER BY a.criado_em DESC
    LIMIT 1;

    -- Em teste, vale o plano escolhido no cadastro, como numa assinatura.
    IF NOT FOUND AND v_matriz.trial_fim > timezone('utc'::text, now()) THEN
        SELECT p.* INTO v_plano
        FROM public.planos p
        WHERE p.id = COALESCE(v_matriz.plano_trial_id, (SELECT x.id FROM public.planos x WHERE x.identificador = 'pro'));
    END IF;

    IF v_plano.id IS NULL OR v_matriz.status_assinatura NOT IN ('ativo', 'trial') THEN
        RAISE EXCEPTION 'O cadastro de filiais exige uma assinatura ativa ou teste dos planos Growth ou Rede.';
    END IF;

    IF v_plano.limite_filiais IS NOT NULL THEN
        IF v_plano.limite_filiais = 0 THEN
            RAISE EXCEPTION 'O % não inclui filiais. Faça upgrade para o Growth ou o Rede.', v_plano.nome;
        END IF;

        SELECT COUNT(*) INTO v_total_filiais FROM public.barbearias WHERE matriz_id = p_matriz_id;
        IF v_total_filiais >= v_plano.limite_filiais THEN
            RAISE EXCEPTION 'O % inclui % filial(is) e o limite já foi atingido. Faça upgrade para o Rede para filiais ilimitadas.',
                v_plano.nome, v_plano.limite_filiais;
        END IF;
    END IF;

    SELECT COALESCE(u.nome, 'Dono'), COALESCE(u.email, p_email), COALESCE(u.telefone, p_telefone), u.foto_url
    INTO v_nome_dono, v_email_dono, v_telefone_dono, v_foto_dono
    FROM public.usuarios u
    WHERE u.id = auth.uid();

    INSERT INTO public.barbearias (
        nome, slug, telefone, email, endereco, bairro, cidade, estado, cep,
        status_assinatura, trial_inicio, trial_fim, onboarding_concluido, matriz_id
    )
    VALUES (
        p_nome, p_slug, p_telefone, p_email, p_endereco, p_bairro, p_cidade, p_estado, p_cep,
        v_matriz.status_assinatura, v_matriz.trial_inicio, v_matriz.trial_fim, false, p_matriz_id
    )
    RETURNING id INTO v_filial_id;

    INSERT INTO public.membros_barbearia (barbearia_id, usuario_id, papel, ativo)
    VALUES (v_filial_id, auth.uid(), 'dono', true);

    INSERT INTO public.profissionais (barbearia_id, usuario_id, nome, email, telefone, foto_url, ativo)
    VALUES (v_filial_id, auth.uid(), COALESCE(v_nome_dono, 'Dono'), v_email_dono, v_telefone_dono, v_foto_dono, true);

    RETURN v_filial_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.obter_unidades_do_usuario()
RETURNS TABLE (
    id uuid,
    nome text,
    slug text,
    bairro text,
    cidade text,
    estado text,
    matriz_id uuid,
    papel text,
    status_assinatura text,
    plano text,
    plano_permite_filiais boolean,
    limite_filiais integer,
    total_filiais integer
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
    WITH base AS (
        SELECT b.*, m.papel, m.criado_em AS membro_desde, COALESCE(b.matriz_id, b.id) AS raiz
        FROM public.membros_barbearia m
        JOIN public.barbearias b ON b.id = m.barbearia_id
        WHERE m.usuario_id = auth.uid()
          AND m.ativo = true
    )
    SELECT
        b.id, b.nome, b.slug, b.bairro, b.cidade, b.estado, b.matriz_id, b.papel, b.status_assinatura,
        pl.identificador AS plano,
        (pl.id IS NOT NULL AND (pl.limite_filiais IS NULL OR pl.limite_filiais > 0)) AS plano_permite_filiais,
        pl.limite_filiais,
        (SELECT COUNT(*)::integer FROM public.barbearias f WHERE f.matriz_id = b.raiz) AS total_filiais
    FROM base b
    LEFT JOIN LATERAL (
        SELECT p.*
        FROM public.planos p
        WHERE p.id = COALESCE(
            (SELECT a.plano_id
             FROM public.assinaturas a
             WHERE a.barbearia_id = b.raiz
               AND a.status = 'ativa'
               AND a.data_fim > timezone('utc'::text, now())
             ORDER BY a.criado_em DESC
             LIMIT 1),
            -- Em teste, vale o plano escolhido no cadastro (Pro nas barbearias antigas).
            (SELECT CASE WHEN r.trial_fim > timezone('utc'::text, now())
                         THEN COALESCE(r.plano_trial_id, (SELECT x.id FROM public.planos x WHERE x.identificador = 'pro'))
                    END
             FROM public.barbearias r WHERE r.id = b.raiz)
        )
    ) pl ON true
    ORDER BY (b.matriz_id IS NOT NULL), b.membro_desde ASC;
$$;

REVOKE ALL ON FUNCTION public.criar_filial(uuid, text, text, text, text, text, text, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.criar_filial(uuid, text, text, text, text, text, text, text, text, text) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.obter_unidades_do_usuario() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.obter_unidades_do_usuario() TO authenticated, service_role;

-- Corrige a coluna de auditoria usada por vincular/desvincular filial:
-- logs_auditoria tem `dados_anteriores` (e não `dados_antigos`).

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

    IF NOT EXISTS (
        SELECT 1
        FROM public.membros_barbearia a
        JOIN public.membros_barbearia b ON b.usuario_id = a.usuario_id
        WHERE a.barbearia_id = p_matriz_id AND a.papel = 'dono' AND a.ativo = true
          AND b.barbearia_id = p_filial_id AND b.papel = 'dono' AND b.ativo = true
    ) THEN
        RAISE EXCEPTION 'As duas unidades precisam ter o mesmo dono.';
    END IF;

    UPDATE public.barbearias
    SET matriz_id = p_matriz_id,
        status_assinatura = v_matriz.status_assinatura,
        trial_inicio = v_matriz.trial_inicio,
        trial_fim = v_matriz.trial_fim
    WHERE id = p_filial_id;

    INSERT INTO public.logs_auditoria (usuario_id, barbearia_id, acao, entidade, entidade_id, dados_anteriores, dados_novos)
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

    UPDATE public.barbearias SET matriz_id = NULL WHERE id = p_filial_id;

    INSERT INTO public.logs_auditoria (usuario_id, barbearia_id, acao, entidade, entidade_id, dados_anteriores, dados_novos)
    VALUES (
        auth.uid(), p_filial_id, 'desvincular_filial', 'barbearias', p_filial_id,
        jsonb_build_object('matriz_id', v_matriz_id), jsonb_build_object('matriz_id', NULL)
    );
END;
$$;

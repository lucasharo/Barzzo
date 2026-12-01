-- Task 14, reativação e desistência: a cobrança agendada começa no fim do período pago
-- e a tolerância cobre o intervalo até a primeira cobrança aprovada.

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

    -- O teste usa os limites do Pro.
    IF v_matriz.trial_fim > now() THEN
        RETURN QUERY SELECT 'teste'::text, v_matriz.trial_fim,
            (SELECT p.id FROM public.planos p WHERE p.identificador = 'pro');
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


CREATE OR REPLACE FUNCTION public.registrar_pagamento_assinatura(
    p_assinatura_id uuid,
    p_mp_payment_id text,
    p_valor numeric DEFAULT NULL
)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_ass public.assinaturas%ROWTYPE;
    v_anterior text;
    v_meses interval;
    v_ja_pagou boolean;
    v_upgrade boolean := false;
    v_inicio timestamptz;
    v_tipo text;
BEGIN
    IF NOT public.eh_service_role() THEN
        RAISE EXCEPTION 'Operação restrita ao processamento de pagamentos.';
    END IF;
    IF COALESCE(p_mp_payment_id, '') = '' THEN
        RAISE EXCEPTION 'Pagamento não informado.';
    END IF;

    SELECT * INTO v_ass FROM public.assinaturas WHERE id = p_assinatura_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Assinatura não encontrada.';
    END IF;
    -- Serializa as transições da mesma barbearia.
    PERFORM 1 FROM public.barbearias WHERE id = v_ass.barbearia_id FOR UPDATE;
    SELECT * INTO v_ass FROM public.assinaturas WHERE id = p_assinatura_id FOR UPDATE;

    SELECT status INTO v_anterior FROM public.assinaturas_pagamentos
    WHERE mercado_pago_payment_id = p_mp_payment_id;
    IF v_anterior IN ('aprovado', 'estornado', 'ignorado') THEN
        RETURN 'repetido';
    END IF;

    v_ja_pagou := EXISTS (
        SELECT 1 FROM public.assinaturas_pagamentos
        WHERE assinatura_id = v_ass.id AND status IN ('aprovado', 'estornado')
    );

    -- Cobrança de assinatura já substituída ou cancelada: registra para análise, sem liberar acesso.
    IF v_ass.status = 'cancelada' THEN
        INSERT INTO public.assinaturas_pagamentos (mercado_pago_payment_id, assinatura_id, barbearia_id, status, valor)
        VALUES (p_mp_payment_id, v_ass.id, v_ass.barbearia_id, 'ignorado', p_valor)
        ON CONFLICT (mercado_pago_payment_id) DO UPDATE SET status = 'ignorado';
        INSERT INTO public.logs_auditoria (barbearia_id, acao, entidade, entidade_id, dados_novos)
        VALUES (v_ass.barbearia_id, 'pagamento_em_assinatura_cancelada', 'assinaturas', v_ass.id,
                jsonb_build_object('mp_payment_id', p_mp_payment_id, 'valor', p_valor));
        RETURN 'ignorado';
    END IF;

    v_meses := make_interval(months => CASE v_ass.ciclo WHEN 'anual' THEN 12 WHEN 'semestral' THEN 6 ELSE 1 END);

    IF v_ass.status IN ('pendente', 'agendada') THEN
        v_upgrade := EXISTS (
            SELECT 1 FROM public.assinaturas
            WHERE barbearia_id = v_ass.barbearia_id AND status = 'ativa' AND id <> v_ass.id AND data_fim > now()
        );
        v_tipo := CASE WHEN v_upgrade THEN 'upgrade' ELSE 'primeira' END;

        -- A nova assinatura substitui a vigente; a anterior é cancelada no Mercado Pago pelo backend.
        UPDATE public.assinaturas
        SET status = 'cancelada', data_cancelamento = COALESCE(data_cancelamento, now()),
            cancelar_no_mp = (mercado_pago_subscription_id IS NOT NULL), atualizado_em = now()
        WHERE barbearia_id = v_ass.barbearia_id AND status IN ('ativa', 'vencida') AND id <> v_ass.id;

        UPDATE public.assinaturas
        SET status = 'ativa', data_inicio = GREATEST(now(), v_ass.data_inicio), data_fim = GREATEST(now(), v_ass.data_inicio) + v_meses, carencia_ate = NULL,
            reajuste_pendente = (valor_primeira_cobranca IS NOT NULL AND valor_primeira_cobranca <> valor),
            mercado_pago_payment_id = p_mp_payment_id, atualizado_em = now()
        WHERE id = v_ass.id;
    ELSE
        -- Renovação. Um período vigente sem fatura registrada (legado) é confirmado, sem somar.
        IF NOT v_ja_pagou AND v_ass.status = 'ativa' AND v_ass.data_fim > now() THEN
            v_tipo := 'primeira';
            UPDATE public.assinaturas
            SET carencia_ate = NULL, mercado_pago_payment_id = p_mp_payment_id, atualizado_em = now()
            WHERE id = v_ass.id;
        ELSE
            v_tipo := 'renovacao';
            IF EXISTS (SELECT 1 FROM public.assinaturas
                       WHERE barbearia_id = v_ass.barbearia_id AND status = 'ativa' AND id <> v_ass.id) THEN
                RAISE EXCEPTION 'Existe outra assinatura ativa para esta barbearia.';
            END IF;
            v_inicio := GREATEST(v_ass.data_fim, now());
            UPDATE public.assinaturas
            SET status = 'ativa', data_inicio = v_inicio, data_fim = v_inicio + v_meses, carencia_ate = NULL,
                mercado_pago_payment_id = p_mp_payment_id,
                mercado_pago_subscription_sequence = COALESCE(mercado_pago_subscription_sequence, 1) + 1,
                atualizado_em = now()
            WHERE id = v_ass.id;
        END IF;
    END IF;

    INSERT INTO public.assinaturas_pagamentos (mercado_pago_payment_id, assinatura_id, barbearia_id, status, tipo, valor)
    VALUES (p_mp_payment_id, v_ass.id, v_ass.barbearia_id, 'aprovado', v_tipo, p_valor)
    ON CONFLICT (mercado_pago_payment_id) DO UPDATE SET status = 'aprovado', tipo = EXCLUDED.tipo, valor = EXCLUDED.valor;

    -- Um período pago encerra o teste.
    UPDATE public.barbearias
    SET trial_fim = LEAST(trial_fim, now()),
        recorrencia_ativa = (v_ass.forma_pagamento = 'cartao' AND v_ass.data_cancelamento IS NULL),
        atualizado_em = now()
    WHERE id = v_ass.barbearia_id;

    PERFORM public.sincronizar_situacao_barbearia(v_ass.barbearia_id);

    INSERT INTO public.logs_auditoria (barbearia_id, acao, entidade, entidade_id, dados_novos)
    VALUES (v_ass.barbearia_id, 'ativar_assinatura', 'assinaturas', v_ass.id,
            jsonb_build_object('mp_payment_id', p_mp_payment_id, 'valor', p_valor, 'tipo', v_tipo));

    RETURN v_tipo;
END;
$$;


-- ============================================================================
-- Desistência no prazo de 7 dias (CDC, art. 49): encerra e registra a devolução.
-- O backend emite os reembolsos no Mercado Pago antes de chamar esta função.
-- ============================================================================
CREATE OR REPLACE FUNCTION public.registrar_desistencia_assinatura(p_assinatura_id uuid)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_ass public.assinaturas%ROWTYPE;
BEGIN
    IF NOT public.eh_service_role() THEN
        RAISE EXCEPTION 'Operação restrita ao processamento de pagamentos.';
    END IF;

    SELECT * INTO v_ass FROM public.assinaturas WHERE id = p_assinatura_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Assinatura não encontrada.';
    END IF;
    IF v_ass.status NOT IN ('ativa', 'agendada', 'pendente') THEN
        RETURN 'sem_mudanca';
    END IF;

    UPDATE public.assinaturas_pagamentos SET status = 'estornado'
    WHERE assinatura_id = p_assinatura_id AND status = 'aprovado';

    UPDATE public.assinaturas
    SET status = 'cancelada',
        data_cancelamento = timezone('utc'::text, now()),
        data_fim = LEAST(data_fim, timezone('utc'::text, now())),
        carencia_ate = NULL,
        cancelar_no_mp = false,
        atualizado_em = timezone('utc'::text, now())
    WHERE id = p_assinatura_id;

    UPDATE public.barbearias
    SET recorrencia_ativa = false, atualizado_em = timezone('utc'::text, now())
    WHERE id = v_ass.barbearia_id;

    PERFORM public.sincronizar_situacao_barbearia(v_ass.barbearia_id);

    INSERT INTO public.logs_auditoria (barbearia_id, acao, entidade, entidade_id, dados_novos)
    VALUES (v_ass.barbearia_id, 'desistencia_assinatura', 'assinaturas', v_ass.id,
            jsonb_build_object('status_anterior', v_ass.status, 'criado_em', v_ass.criado_em));
    RETURN 'desistida';
END;
$$;

REVOKE ALL ON FUNCTION public.registrar_desistencia_assinatura(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.registrar_desistencia_assinatura(uuid) TO service_role;

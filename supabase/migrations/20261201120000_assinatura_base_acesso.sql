-- Task 14, Etapa 1: preço anual, situação de acesso calculada no banco, bloqueio de
-- barbearias sem teste, período pago ou tolerância válidos, e suspensão pelo Admin.

-- ============================================================================
-- 1. Estrutura
-- ============================================================================

ALTER TABLE public.planos ADD COLUMN IF NOT EXISTS preco_anual NUMERIC(10,2);
UPDATE public.planos SET preco_anual = CASE identificador
    WHEN 'solo' THEN 499.00
    WHEN 'pro' THEN 999.00
    WHEN 'growth' THEN 1899.00
    WHEN 'rede' THEN 3499.00
END;
ALTER TABLE public.planos ALTER COLUMN preco_anual SET NOT NULL;

ALTER TABLE public.assinaturas DROP CONSTRAINT IF EXISTS assinaturas_ciclo_check;
ALTER TABLE public.assinaturas ADD CONSTRAINT assinaturas_ciclo_check
    CHECK (ciclo IN ('mensal', 'semestral', 'anual'));

ALTER TABLE public.assinaturas DROP CONSTRAINT IF EXISTS assinaturas_status_check;
ALTER TABLE public.assinaturas ADD CONSTRAINT assinaturas_status_check
    CHECK (status IN ('trial', 'pendente', 'agendada', 'ativa', 'vencida', 'suspensa', 'cancelada'));

ALTER TABLE public.assinaturas ADD COLUMN IF NOT EXISTS carencia_ate TIMESTAMPTZ;

ALTER TABLE public.barbearias DROP CONSTRAINT IF EXISTS barbearias_status_assinatura_check;
ALTER TABLE public.barbearias ADD CONSTRAINT barbearias_status_assinatura_check
    CHECK (status_assinatura IN ('trial', 'ativo', 'inadimplente', 'cancelado', 'vencida', 'suspensa'));

-- ============================================================================
-- 2. Situação de acesso (fonte de verdade). Filiais seguem a matriz.
-- ============================================================================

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

    IF FOUND AND v_matriz.trial_fim + v_tolerancia > now() THEN
        RETURN QUERY SELECT 'tolerancia'::text, v_matriz.trial_fim + v_tolerancia, v_agendada.plano_id;
        RETURN;
    END IF;

    RETURN QUERY SELECT 'bloqueada'::text, NULL::timestamptz, NULL::uuid;
END;
$$;

CREATE OR REPLACE FUNCTION public.barbearia_pode_operar(p_barbearia_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
    SELECT s.situacao IN ('teste', 'ativa', 'tolerancia')
    FROM public.calcular_situacao_assinatura(p_barbearia_id) s;
$$;

-- Detalhes do plano e limites: somente equipe da barbearia, Admin ou backend.
CREATE OR REPLACE FUNCTION public.situacao_assinatura(p_barbearia_id uuid)
RETURNS TABLE (
    situacao text,
    acesso_ate timestamptz,
    plano text,
    limite_profissionais integer,
    limite_filiais integer
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
    IF NOT (
        public.eh_service_role()
        OR COALESCE(public.eh_admin(), false)
        OR EXISTS (
            SELECT 1 FROM public.membros_barbearia m
            WHERE m.barbearia_id = p_barbearia_id AND m.usuario_id = auth.uid() AND m.ativo = true
        )
    ) THEN
        RAISE EXCEPTION 'Você não tem acesso à assinatura desta barbearia.';
    END IF;

    RETURN QUERY
    SELECT s.situacao, s.acesso_ate, p.identificador, p.limite_profissionais, p.limite_filiais
    FROM public.calcular_situacao_assinatura(p_barbearia_id) s
    LEFT JOIN public.planos p ON p.id = s.plano_id;
END;
$$;

-- ============================================================================
-- 3. Cache em barbearias.status_assinatura (usado pelas telas)
-- ============================================================================

CREATE OR REPLACE FUNCTION public.sincronizar_situacao_barbearia(p_barbearia_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_status text;
BEGIN
    SELECT CASE s.situacao
        WHEN 'teste' THEN 'trial'
        WHEN 'ativa' THEN 'ativo'
        WHEN 'tolerancia' THEN 'ativo'
        WHEN 'suspensa' THEN 'suspensa'
        ELSE 'vencida'
    END INTO v_status
    FROM public.calcular_situacao_assinatura(p_barbearia_id) s;

    UPDATE public.barbearias
    SET status_assinatura = v_status, atualizado_em = timezone('utc'::text, now())
    WHERE id = p_barbearia_id AND status_assinatura IS DISTINCT FROM v_status;
END;
$$;

CREATE OR REPLACE FUNCTION public.atualizar_situacao_assinaturas()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_id uuid;
    v_total integer := 0;
BEGIN
    -- Encerra períodos vencidos que não estão em tolerância.
    UPDATE public.assinaturas a
    SET status = 'vencida', atualizado_em = timezone('utc'::text, now())
    FROM public.barbearias b
    WHERE b.id = a.barbearia_id
      AND a.status = 'ativa'
      AND a.data_fim <= now()
      AND COALESCE(a.carencia_ate, a.data_fim) <= now()
      AND NOT (
          COALESCE(b.recorrencia_ativa, false)
          AND a.mercado_pago_subscription_id IS NOT NULL
          AND a.data_cancelamento IS NULL
          AND a.data_fim + interval '7 days' > now()
      );

    FOR v_id IN SELECT b.id FROM public.barbearias b WHERE b.matriz_id IS NULL LOOP
        PERFORM public.sincronizar_situacao_barbearia(v_id);
        v_total := v_total + 1;
    END LOOP;
    RETURN v_total;
END;
$$;

-- ============================================================================
-- 4. Suspensão: só o Admin retira. Pagamentos e rotinas não sobrescrevem.
-- ============================================================================

CREATE OR REPLACE FUNCTION public.preservar_suspensao_barbearia()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
    IF OLD.status_assinatura = 'suspensa'
       AND NEW.status_assinatura IS DISTINCT FROM 'suspensa'
       AND COALESCE(current_setting('barzzo.reativar_barbearia', true), '') <> 'sim' THEN
        NEW.status_assinatura := 'suspensa';
    END IF;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trigger_preservar_suspensao_barbearia ON public.barbearias;
CREATE TRIGGER trigger_preservar_suspensao_barbearia
    BEFORE UPDATE OF status_assinatura ON public.barbearias
    FOR EACH ROW EXECUTE FUNCTION public.preservar_suspensao_barbearia();

CREATE OR REPLACE FUNCTION public.definir_suspensao_barbearia(p_barbearia_id uuid, p_suspender boolean)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_status text;
BEGIN
    IF NOT COALESCE(public.eh_admin(), false) THEN
        RAISE EXCEPTION 'Acesso restrito ao Admin do Barzzo.';
    END IF;

    IF p_suspender THEN
        UPDATE public.barbearias SET status_assinatura = 'suspensa' WHERE id = p_barbearia_id;
    ELSE
        PERFORM set_config('barzzo.reativar_barbearia', 'sim', true);
        UPDATE public.barbearias SET status_assinatura = 'vencida' WHERE id = p_barbearia_id;
        PERFORM public.sincronizar_situacao_barbearia(p_barbearia_id);
        PERFORM set_config('barzzo.reativar_barbearia', '', true);
    END IF;

    SELECT b.status_assinatura INTO v_status FROM public.barbearias b WHERE b.id = p_barbearia_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Barbearia não encontrada.';
    END IF;

    INSERT INTO public.logs_auditoria (usuario_id, barbearia_id, acao, entidade, entidade_id, dados_novos)
    VALUES (
        auth.uid(), p_barbearia_id,
        CASE WHEN p_suspender THEN 'suspender_barbearia' ELSE 'reativar_barbearia' END,
        'barbearias', p_barbearia_id, jsonb_build_object('status_assinatura', v_status)
    );
    RETURN v_status;
END;
$$;

-- ============================================================================
-- 5. Bloqueio de novos agendamentos (os já marcados são preservados)
-- ============================================================================

CREATE OR REPLACE FUNCTION public.bloquear_agendamento_sem_acesso()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
    IF NOT public.barbearia_pode_operar(NEW.barbearia_id) THEN
        RAISE EXCEPTION 'Esta barbearia não está recebendo novos agendamentos no momento.';
    END IF;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trigger_bloquear_agendamento_sem_acesso ON public.agendamentos;
CREATE TRIGGER trigger_bloquear_agendamento_sem_acesso
    BEFORE INSERT ON public.agendamentos
    FOR EACH ROW EXECUTE FUNCTION public.bloquear_agendamento_sem_acesso();

-- ============================================================================
-- 6. Funções existentes
-- ============================================================================

CREATE OR REPLACE FUNCTION public.processar_confirmacao_pagamento_assinatura(p_barbearia_id uuid, p_plano_id uuid, p_ciclo text, p_valor numeric, p_mp_payment_id text DEFAULT NULL::text, p_mp_subscription_id text DEFAULT NULL::text, p_mp_referencia_id text DEFAULT NULL::text, p_mp_network_transaction_id text DEFAULT NULL::text, p_mp_network_transaction_link_id text DEFAULT NULL::text, p_mp_subscription_sequence integer DEFAULT 1, p_assinatura_id uuid DEFAULT NULL::uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_assinatura_id UUID;
  v_payment_id TEXT;
  v_data_fim TIMESTAMPTZ;
  v_meses INTEGER := CASE p_ciclo WHEN 'anual' THEN 12 WHEN 'semestral' THEN 6 ELSE 1 END;
BEGIN
  IF NOT public.eh_service_role() THEN
    RAISE EXCEPTION 'Operação restrita ao processamento de pagamentos.';
  END IF;

  IF p_mp_payment_id IS NOT NULL THEN
    SELECT assinatura_id INTO v_assinatura_id
    FROM public.assinaturas_pagamentos
    WHERE mercado_pago_payment_id = p_mp_payment_id;
    IF FOUND THEN RETURN v_assinatura_id; END IF;

    SELECT id INTO v_assinatura_id
    FROM public.assinaturas
    WHERE mercado_pago_payment_id = p_mp_payment_id;
    IF FOUND THEN RETURN v_assinatura_id; END IF;
  END IF;

  IF p_assinatura_id IS NOT NULL THEN
    SELECT id, mercado_pago_payment_id, data_fim
      INTO v_assinatura_id, v_payment_id, v_data_fim
    FROM public.assinaturas
    WHERE id = p_assinatura_id AND barbearia_id = p_barbearia_id AND (status IN ('pendente', 'agendada', 'ativa') OR (status = 'vencida' AND p_mp_payment_id IS NOT NULL))
    FOR UPDATE;

    IF FOUND THEN
      IF p_mp_payment_id IS NOT NULL THEN
        INSERT INTO public.assinaturas_pagamentos (mercado_pago_payment_id, assinatura_id, barbearia_id)
        VALUES (p_mp_payment_id, v_assinatura_id, p_barbearia_id)
        ON CONFLICT (mercado_pago_payment_id) DO NOTHING;
        IF NOT FOUND THEN
          SELECT assinatura_id INTO v_assinatura_id FROM public.assinaturas_pagamentos WHERE mercado_pago_payment_id = p_mp_payment_id;
          RETURN v_assinatura_id;
        END IF;
      END IF;

      -- Uma única assinatura vigente por barbearia.
      UPDATE public.assinaturas
      SET status = 'cancelada', data_cancelamento = timezone('utc'::text, now()), atualizado_em = timezone('utc'::text, now())
      WHERE barbearia_id = p_barbearia_id AND status = 'ativa' AND id <> v_assinatura_id;

      UPDATE public.assinaturas
      SET status = 'ativa',
          mercado_pago_subscription_id = COALESCE(p_mp_subscription_id, mercado_pago_subscription_id),
          mercado_pago_payment_id = COALESCE(p_mp_payment_id, mercado_pago_payment_id),
          mercado_pago_referencia_id = COALESCE(p_mp_referencia_id, mercado_pago_referencia_id),
          mercado_pago_network_transaction_id = COALESCE(p_mp_network_transaction_id, mercado_pago_network_transaction_id),
          mercado_pago_network_transaction_link_id = COALESCE(p_mp_network_transaction_link_id, mercado_pago_network_transaction_link_id),
          data_fim = CASE
            WHEN status IN ('pendente', 'agendada', 'vencida') THEN timezone('utc'::text, now()) + (v_meses || ' months')::INTERVAL
            WHEN p_mp_payment_id IS NOT NULL AND v_payment_id IS NOT NULL
              THEN GREATEST(data_fim, timezone('utc'::text, now())) + (v_meses || ' months')::INTERVAL
            ELSE data_fim
          END,
          mercado_pago_subscription_sequence = CASE
            WHEN p_mp_payment_id IS NULL THEN GREATEST(COALESCE(mercado_pago_subscription_sequence, 1), 1)
            WHEN v_payment_id IS NULL THEN GREATEST(COALESCE(mercado_pago_subscription_sequence, 1), 1)
            ELSE COALESCE(mercado_pago_subscription_sequence, 1) + 1
          END,
          atualizado_em = timezone('utc'::text, now())
      WHERE id = v_assinatura_id;

      PERFORM public.sincronizar_situacao_barbearia(p_barbearia_id);
      RETURN v_assinatura_id;
    END IF;
  END IF;

  IF p_mp_subscription_id IS NOT NULL THEN
    SELECT id, mercado_pago_payment_id, data_fim
      INTO v_assinatura_id, v_payment_id, v_data_fim
    FROM public.assinaturas
    WHERE mercado_pago_subscription_id = p_mp_subscription_id
      AND (status = 'ativa' OR (status = 'vencida' AND p_mp_payment_id IS NOT NULL))
    ORDER BY criado_em DESC
    LIMIT 1
    FOR UPDATE;

    IF FOUND THEN
      IF p_mp_payment_id IS NOT NULL THEN
        INSERT INTO public.assinaturas_pagamentos (mercado_pago_payment_id, assinatura_id, barbearia_id)
        VALUES (p_mp_payment_id, v_assinatura_id, p_barbearia_id)
        ON CONFLICT (mercado_pago_payment_id) DO NOTHING;
        IF NOT FOUND THEN
          SELECT assinatura_id INTO v_assinatura_id FROM public.assinaturas_pagamentos WHERE mercado_pago_payment_id = p_mp_payment_id;
          RETURN v_assinatura_id;
        END IF;

        UPDATE public.assinaturas
        SET status = 'ativa',
            mercado_pago_payment_id = p_mp_payment_id,
            mercado_pago_referencia_id = COALESCE(p_mp_referencia_id, mercado_pago_referencia_id),
            mercado_pago_network_transaction_id = COALESCE(p_mp_network_transaction_id, mercado_pago_network_transaction_id),
            mercado_pago_network_transaction_link_id = COALESCE(p_mp_network_transaction_link_id, mercado_pago_network_transaction_link_id),
            mercado_pago_subscription_sequence = CASE
              WHEN v_payment_id IS NULL THEN GREATEST(COALESCE(mercado_pago_subscription_sequence, 1), 1)
              ELSE COALESCE(mercado_pago_subscription_sequence, 1) + 1
            END,
            data_fim = CASE
              WHEN status = 'vencida' THEN timezone('utc'::text, now()) + (v_meses || ' months')::INTERVAL
              WHEN v_payment_id IS NULL THEN data_fim
              ELSE GREATEST(data_fim, timezone('utc'::text, now())) + (v_meses || ' months')::INTERVAL
            END,
            atualizado_em = timezone('utc'::text, now())
        WHERE id = v_assinatura_id;
      END IF;

      PERFORM public.sincronizar_situacao_barbearia(p_barbearia_id);
      RETURN v_assinatura_id;
    END IF;
  END IF;

  -- Evento sem pagamento nunca cria um novo período para uma assinatura já registrada.
  IF p_mp_payment_id IS NULL THEN
    SELECT id INTO v_assinatura_id
    FROM public.assinaturas
    WHERE barbearia_id = p_barbearia_id
      AND (id = p_assinatura_id OR mercado_pago_subscription_id = p_mp_subscription_id)
    ORDER BY criado_em DESC
    LIMIT 1;
    IF FOUND THEN RETURN v_assinatura_id; END IF;
  END IF;

  UPDATE public.assinaturas
  SET status = 'cancelada', data_cancelamento = timezone('utc'::text, now()), atualizado_em = timezone('utc'::text, now())
  WHERE barbearia_id = p_barbearia_id AND status = 'ativa';

  INSERT INTO public.assinaturas (
    barbearia_id, plano_id, ciclo, status, data_inicio, data_fim,
    mercado_pago_payment_id, mercado_pago_subscription_id, valor,
    mercado_pago_referencia_id, mercado_pago_network_transaction_id,
    mercado_pago_network_transaction_link_id, mercado_pago_subscription_sequence
  ) VALUES (
    p_barbearia_id, p_plano_id, p_ciclo, 'ativa', timezone('utc'::text, now()),
    timezone('utc'::text, now()) + (v_meses || ' months')::INTERVAL,
    p_mp_payment_id, p_mp_subscription_id, p_valor,
    p_mp_referencia_id, p_mp_network_transaction_id,
    p_mp_network_transaction_link_id, GREATEST(COALESCE(p_mp_subscription_sequence, 1), 1)
  ) RETURNING id INTO v_assinatura_id;

  IF p_mp_payment_id IS NOT NULL THEN
    INSERT INTO public.assinaturas_pagamentos (mercado_pago_payment_id, assinatura_id, barbearia_id)
    VALUES (p_mp_payment_id, v_assinatura_id, p_barbearia_id)
    ON CONFLICT (mercado_pago_payment_id) DO NOTHING;
  END IF;

  PERFORM public.sincronizar_situacao_barbearia(p_barbearia_id);

  INSERT INTO public.logs_auditoria (
    usuario_id, barbearia_id, acao, entidade, entidade_id, dados_novos
  ) VALUES (
    NULL, p_barbearia_id, 'ativar_assinatura', 'assinaturas', v_assinatura_id,
    jsonb_build_object(
      'plano_id', p_plano_id, 'ciclo', p_ciclo, 'valor', p_valor,
      'mp_payment_id', p_mp_payment_id, 'mp_subscription_id', p_mp_subscription_id,
      'mp_referencia_id', p_mp_referencia_id
    )
  );
  RETURN v_assinatura_id;
END;
$function$;

CREATE OR REPLACE FUNCTION public.obter_metricas_admin_global()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
    v_total_barbearias INTEGER := 0;
    v_barbearias_ativas INTEGER := 0;
    v_barbearias_trial INTEGER := 0;
    v_total_assinantes INTEGER := 0;
    v_mrr_estimado NUMERIC(10,2) := 0.00;
    v_total_agendamentos INTEGER := 0;
    v_total_usuarios INTEGER := 0;
BEGIN
    IF NOT COALESCE(public.eh_admin(), false) THEN
        RAISE EXCEPTION 'Acesso restrito ao Admin do Barzzo.';
    END IF;

    SELECT
        COUNT(*),
        COUNT(*) FILTER (WHERE status_assinatura = 'ativo'),
        COUNT(*) FILTER (WHERE status_assinatura = 'trial')
    INTO
        v_total_barbearias,
        v_barbearias_ativas,
        v_barbearias_trial
    FROM public.barbearias;

    SELECT
        COUNT(*),
        COALESCE(
            SUM(
                CASE
                    WHEN ciclo = 'semestral' THEN ROUND(valor / 6.0, 2)
                    WHEN ciclo = 'anual' THEN ROUND(valor / 12.0, 2)
                    ELSE valor
                END
            ),
            0.00
        )
    INTO
        v_total_assinantes,
        v_mrr_estimado
    FROM public.assinaturas
    WHERE status = 'ativa';

    SELECT COUNT(*) INTO v_total_agendamentos FROM public.agendamentos;
    SELECT COUNT(*) INTO v_total_usuarios FROM public.usuarios;

    RETURN jsonb_build_object(
        'total_barbearias', v_total_barbearias,
        'barbearias_ativas', v_barbearias_ativas,
        'barbearias_trial', v_barbearias_trial,
        'total_assinantes', v_total_assinantes,
        'mrr_estimado', v_mrr_estimado,
        'total_agendamentos', v_total_agendamentos,
        'total_usuarios', v_total_usuarios
    );
END;
$function$;

CREATE OR REPLACE FUNCTION public.buscar_barbearias_com_distancia(p_latitude numeric DEFAULT NULL::numeric, p_longitude numeric DEFAULT NULL::numeric, p_busca_nome text DEFAULT NULL::text, p_raio_km numeric DEFAULT NULL::numeric, p_faixa_preco text DEFAULT 'todos'::text, p_nota_minima numeric DEFAULT NULL::numeric, p_ordenacao text DEFAULT 'relevancia'::text, p_busca_localidade text DEFAULT NULL::text, p_limite integer DEFAULT 10, p_deslocamento integer DEFAULT 0)
 RETURNS TABLE(id uuid, nome text, slug text, logo_url text, foto_capa_url text, telefone text, endereco text, bairro text, cidade text, estado text, cep text, latitude numeric, longitude numeric, distancia_km numeric, preco_corte numeric, menor_preco numeric, maior_preco numeric, media_nota numeric, total_avaliacoes bigint, total_servicos bigint, servicos jsonb)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
BEGIN
    RETURN QUERY
    WITH resultados AS (
        SELECT
            b.id,
            b.nome,
            b.slug,
            b.logo_url,
            COALESCE(
                (
                    SELECT gf.foto_url FROM public.galeria_fotos gf
                    WHERE gf.barbearia_id = b.id AND gf.destaque_capa = true
                    ORDER BY gf.created_at DESC LIMIT 1
                ),
                (
                    SELECT gf.foto_url FROM public.galeria_fotos gf
                    WHERE gf.barbearia_id = b.id
                    ORDER BY gf.ordem ASC, gf.created_at ASC LIMIT 1
                ),
                b.logo_url
            ) AS foto_capa_url,
            b.telefone,
            b.endereco,
            b.bairro,
            b.cidade,
            b.estado,
            b.cep,
            b.latitude,
            b.longitude,
            public.calcular_distancia_km(p_latitude, p_longitude, b.latitude, b.longitude) AS distancia_km,
            COALESCE((
                SELECT s.preco FROM public.servicos s
                WHERE s.barbearia_id = b.id AND s.ativo = true
                  AND (s.nome ILIKE '%corte%' OR s.nome ILIKE '%cabelo%')
                ORDER BY s.preco ASC LIMIT 1
            ), NULL) AS preco_corte,
            (
                SELECT MIN(s.preco) FROM public.servicos s
                WHERE s.barbearia_id = b.id AND s.ativo = true AND s.preco > 0
            ) AS menor_preco,
            (
                SELECT MAX(s.preco) FROM public.servicos s
                WHERE s.barbearia_id = b.id AND s.ativo = true AND s.preco > 0
            ) AS maior_preco,
            COALESCE((
                SELECT ROUND(AVG(a.nota)::numeric, 1) FROM public.avaliacoes a
                WHERE a.barbearia_id = b.id
            ), 0.0) AS media_nota,
            COALESCE((
                SELECT COUNT(a.id) FROM public.avaliacoes a
                WHERE a.barbearia_id = b.id
            ), 0::bigint) AS total_avaliacoes,
            COALESCE((
                SELECT COUNT(s.id) FROM public.servicos s
                WHERE s.barbearia_id = b.id AND s.ativo = true
            ), 0::bigint) AS total_servicos,
            COALESCE((
                SELECT jsonb_agg(jsonb_build_object(
                    'id', s.id, 'nome', s.nome, 'preco', s.preco, 'ativo', s.ativo
                ))
                FROM public.servicos s
                WHERE s.barbearia_id = b.id AND s.ativo = true
            ), '[]'::jsonb) AS servicos
        FROM public.barbearias b
        WHERE b.ativa = true
          AND public.barbearia_possui_horarios_ativos(b.id) = true
          AND public.barbearia_pode_operar(b.id)
          AND (p_busca_nome IS NULL OR b.nome ILIKE '%' || p_busca_nome || '%')
          AND (
              p_raio_km IS NULL
              OR p_latitude IS NULL
              OR p_longitude IS NULL
              OR b.latitude IS NULL
              OR b.longitude IS NULL
              OR public.calcular_distancia_km(p_latitude, p_longitude, b.latitude, b.longitude) <= p_raio_km
          )
    ), filtrados AS (
        SELECT r.*
        FROM resultados r
        WHERE CASE p_faixa_preco
            WHEN 'ate-35' THEN COALESCE(r.preco_corte, r.menor_preco) <= 35
            WHEN 'ate-50' THEN COALESCE(r.preco_corte, r.menor_preco) <= 50
            WHEN 'ate-75' THEN COALESCE(r.preco_corte, r.menor_preco) <= 75
            WHEN 'acima-75' THEN COALESCE(r.preco_corte, r.menor_preco) > 75
            ELSE true
        END
          AND (
              p_nota_minima IS NULL
              OR (r.total_avaliacoes > 0 AND r.media_nota >= p_nota_minima)
          )
          AND (
              p_busca_localidade IS NULL
              OR EXISTS (
                  SELECT 1
                  FROM regexp_split_to_table(p_busca_localidade, '[,[:space:]-]+') AS termo(valor)
                  WHERE length(termo.valor) >= 2
                    AND translate(
                        lower(concat_ws(' ', r.bairro, r.cidade, r.estado, r.endereco)),
                        'áàâãäéèêëíìîïóòôõöúùûüç',
                        'aaaaaeeeeiiiiooooouuuuc'
                    ) ILIKE '%' || termo.valor || '%'
              )
              OR (
                  length(regexp_replace(p_busca_localidade, '[^0-9]', '', 'g')) >= 4
                  AND regexp_replace(COALESCE(r.cep, ''), '[^0-9]', '', 'g')
                      LIKE '%' || regexp_replace(p_busca_localidade, '[^0-9]', '', 'g') || '%'
              )
          )
    )
    SELECT
        f.id,
        f.nome,
        f.slug,
        f.logo_url,
        f.foto_capa_url,
        f.telefone,
        f.endereco,
        f.bairro,
        f.cidade,
        f.estado,
        f.cep,
        f.latitude,
        f.longitude,
        f.distancia_km,
        f.preco_corte,
        f.menor_preco,
        f.maior_preco,
        f.media_nota,
        f.total_avaliacoes,
        f.total_servicos,
        f.servicos
    FROM filtrados f
    ORDER BY
        CASE
            WHEN p_ordenacao = 'distancia'
              OR (p_ordenacao = 'relevancia' AND p_latitude IS NOT NULL)
            THEN f.distancia_km
        END ASC NULLS LAST,
        CASE WHEN p_ordenacao = 'menor-preco' THEN COALESCE(f.preco_corte, f.menor_preco) END ASC NULLS LAST,
        CASE WHEN p_ordenacao = 'maior-preco' THEN COALESCE(f.preco_corte, f.menor_preco) END DESC NULLS LAST,
        CASE WHEN p_ordenacao = 'melhor-nota' THEN f.media_nota END DESC NULLS LAST,
        CASE WHEN p_ordenacao = 'melhor-nota' THEN f.total_avaliacoes END DESC NULLS LAST,
        f.nome ASC,
        f.id ASC
    LIMIT LEAST(GREATEST(COALESCE(p_limite, 10), 1), 50)
    OFFSET GREATEST(COALESCE(p_deslocamento, 0), 0);
END;
$function$;

CREATE OR REPLACE FUNCTION public.buscar_horarios_disponiveis(p_barbearia_id uuid, p_servico_id uuid, p_data date, p_profissional_id uuid DEFAULT NULL::uuid)
 RETURNS TABLE(horario text, duracao_minutos integer, profissional_id uuid, profissional_nome text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
    v_dia_semana SMALLINT;
    v_horario_barbearia RECORD;
    v_servico RECORD;
    v_prof RECORD;
    v_jornada RECORD;
    v_slot_atual TIME;
    v_slot_fim TIME;
    v_duracao_interval INTERVAL;
    v_limite_inicio TIME;
    v_limite_fim TIME;
    v_valido BOOLEAN;
    v_passo_minutos INTEGER := 15; -- Intervalo de passo de slot padrão
    v_agora_local TIMESTAMP := (now() AT TIME ZONE 'America/Sao_Paulo');
BEGIN
    IF NOT public.barbearia_pode_operar(p_barbearia_id) THEN
        RETURN;
    END IF;

    v_dia_semana := EXTRACT(DOW FROM p_data)::SMALLINT;

    -- 1. Obter serviço ativo
    SELECT * INTO v_servico
    FROM public.servicos s
    WHERE s.id = p_servico_id
      AND s.barbearia_id = p_barbearia_id
      AND s.ativo = true;

    IF NOT FOUND THEN
        RETURN;
    END IF;

    v_duracao_interval := (v_servico.duracao_minutos || ' minutes')::INTERVAL;

    -- 2. Verificar horário de funcionamento da barbearia no dia
    SELECT * INTO v_horario_barbearia
    FROM public.horarios_barbearia hb
    WHERE hb.barbearia_id = p_barbearia_id
      AND hb.dia_semana = v_dia_semana
      AND hb.ativo = true;

    IF NOT FOUND THEN
        RETURN;
    END IF;

    -- 3. Para cada profissional apto
    FOR v_prof IN
        SELECT p.id, p.nome
        FROM public.profissionais p
        JOIN public.profissionais_servicos ps ON ps.profissional_id = p.id
        WHERE p.barbearia_id = p_barbearia_id
          AND p.ativo = true
          AND ps.servico_id = p_servico_id
          AND ps.ativo = true
          AND (p_profissional_id IS NULL OR p.id = p_profissional_id)
        ORDER BY p.nome ASC
    LOOP
        -- Obter jornada do profissional
        SELECT * INTO v_jornada
        FROM public.jornadas_profissionais jp
        WHERE jp.profissional_id = v_prof.id
          AND jp.dia_semana = v_dia_semana
          AND jp.ativo = true;

        IF FOUND THEN
            -- O limite operacional é a interseção entre o funcionamento e a jornada
            v_limite_inicio := GREATEST(v_horario_barbearia.hora_abertura, v_jornada.hora_inicio);
            v_limite_fim := LEAST(v_horario_barbearia.hora_fechamento, v_jornada.hora_fim);

            v_slot_atual := v_limite_inicio;

            WHILE (v_slot_atual + v_duracao_interval) <= v_limite_fim LOOP
                v_slot_fim := (v_slot_atual + v_duracao_interval)::TIME;
                v_valido := true;

                -- Checagem 1: Almoço da barbearia
                IF v_horario_barbearia.hora_inicio_almoco IS NOT NULL AND v_horario_barbearia.hora_fim_almoco IS NOT NULL THEN
                    IF v_slot_atual < v_horario_barbearia.hora_fim_almoco AND v_slot_fim > v_horario_barbearia.hora_inicio_almoco THEN
                        v_valido := false;
                    END IF;
                END IF;

                -- Checagem 2: Pausa do profissional
                IF v_valido AND v_jornada.hora_inicio_pausa IS NOT NULL AND v_jornada.hora_fim_pausa IS NOT NULL THEN
                    IF v_slot_atual < v_jornada.hora_fim_pausa AND v_slot_fim > v_jornada.hora_inicio_pausa THEN
                        v_valido := false;
                    END IF;
                END IF;

                -- Checagem 3: Bloqueios pontuais de agenda (geral da barbearia ou do profissional)
                IF v_valido THEN
                    IF EXISTS (
                        SELECT 1 FROM public.bloqueios_agenda ba
                        WHERE ba.barbearia_id = p_barbearia_id
                          AND (ba.profissional_id IS NULL OR ba.profissional_id = v_prof.id)
                          AND ba.inicio < ((p_data + v_slot_fim) AT TIME ZONE 'America/Sao_Paulo')
                          AND ba.fim > ((p_data + v_slot_atual) AT TIME ZONE 'America/Sao_Paulo')
                    ) THEN
                        v_valido := false;
                    END IF;
                END IF;

                -- Checagem 3b: Agendamentos ativos do profissional que sobreponham o intervalo
                IF v_valido THEN
                    IF EXISTS (
                        SELECT 1 FROM public.agendamentos ag
                        WHERE ag.profissional_id = v_prof.id
                          AND ag.status NOT IN ('cancelado', 'nao_compareceu')
                          AND ag.inicio_previsto < ((p_data + v_slot_fim) AT TIME ZONE 'America/Sao_Paulo')
                          AND ag.fim_previsto > ((p_data + v_slot_atual) AT TIME ZONE 'America/Sao_Paulo')
                    ) THEN
                        v_valido := false;
                    END IF;
                END IF;

                -- Checagem 4: Horário no passado (se for a data de hoje em Brasília)
                IF v_valido AND p_data = v_agora_local::date THEN
                    IF v_slot_atual <= v_agora_local::time THEN
                        v_valido := false;
                    END IF;
                END IF;

                -- Se válido, emitir linha
                IF v_valido THEN
                    horario := to_char(v_slot_atual, 'HH24:MI');
                    duracao_minutos := v_servico.duracao_minutos;
                    profissional_id := v_prof.id;
                    profissional_nome := v_prof.nome;
                    RETURN NEXT;
                END IF;

                v_slot_atual := (v_slot_atual + (v_passo_minutos || ' minutes')::INTERVAL)::TIME;
            END LOOP;
        END IF;
    END LOOP;
END;
$function$;

CREATE OR REPLACE FUNCTION public.buscar_horarios_disponiveis_multiplos_servicos(p_barbearia_id uuid, p_servicos_ids uuid[], p_data date, p_profissional_id uuid DEFAULT NULL::uuid)
 RETURNS TABLE(horario text, duracao_minutos integer, profissional_id uuid, profissional_nome text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
    v_dia_semana SMALLINT;
    v_horario_barbearia RECORD;
    v_prof RECORD;
    v_jornada RECORD;
    v_slot_atual TIME;
    v_slot_fim TIME;
    v_limite_inicio TIME;
    v_limite_fim TIME;
    v_limite_inicio_minutos INTEGER;
    v_limite_fim_minutos INTEGER;
    v_slot_inicio_minutos INTEGER;
    v_slot_fim_minutos INTEGER;
    v_quantidade_servicos INTEGER;
    v_total_servicos INTEGER;
    v_duracao_total BIGINT;
    v_valido BOOLEAN;
    v_passo_minutos INTEGER := 15;
    v_agora_local TIMESTAMP := now() AT TIME ZONE 'America/Sao_Paulo';
BEGIN
    IF NOT public.barbearia_pode_operar(p_barbearia_id) THEN
        RETURN;
    END IF;

    IF p_data IS NULL
       OR p_data < v_agora_local::DATE
       OR p_servicos_ids IS NULL
       OR cardinality(p_servicos_ids) = 0
       OR cardinality(p_servicos_ids) > 4 THEN
        RETURN;
    END IF;

    v_quantidade_servicos := cardinality(p_servicos_ids);

    SELECT COUNT(*)::INTEGER, COALESCE(SUM(s.duracao_minutos), 0)
      INTO v_total_servicos, v_duracao_total
    FROM public.servicos s
    WHERE s.id = ANY(p_servicos_ids)
      AND s.barbearia_id = p_barbearia_id
      AND s.ativo = true;

    -- A contagem também rejeita IDs duplicados, inativos ou de outra barbearia.
    IF v_total_servicos <> v_quantidade_servicos
       OR v_duracao_total <= 0
       OR v_duracao_total > 1440 THEN
        RETURN;
    END IF;

    v_dia_semana := EXTRACT(DOW FROM p_data)::SMALLINT;

    SELECT * INTO v_horario_barbearia
    FROM public.horarios_barbearia hb
    WHERE hb.barbearia_id = p_barbearia_id
      AND hb.dia_semana = v_dia_semana
      AND hb.ativo = true;

    IF NOT FOUND THEN
        RETURN;
    END IF;

    FOR v_prof IN
        SELECT p.id, p.nome
        FROM public.profissionais p
        JOIN public.profissionais_servicos ps ON ps.profissional_id = p.id
        JOIN public.servicos s ON s.id = ps.servico_id
        WHERE p.barbearia_id = p_barbearia_id
          AND p.ativo = true
          AND ps.ativo = true
          AND s.ativo = true
          AND s.barbearia_id = p_barbearia_id
          AND ps.servico_id = ANY(p_servicos_ids)
          AND (p_profissional_id IS NULL OR p.id = p_profissional_id)
        GROUP BY p.id, p.nome
        HAVING COUNT(DISTINCT ps.servico_id) = v_quantidade_servicos
        ORDER BY (
            SELECT COUNT(*)
            FROM public.agendamentos ag
            WHERE ag.profissional_id = p.id
              AND ag.status NOT IN ('cancelado', 'nao_compareceu')
              AND ag.inicio_previsto >= (p_data::TIMESTAMP AT TIME ZONE 'America/Sao_Paulo')
              AND ag.inicio_previsto < ((p_data + 1)::TIMESTAMP AT TIME ZONE 'America/Sao_Paulo')
        ) ASC, p.nome ASC, p.id ASC
    LOOP
        SELECT * INTO v_jornada
        FROM public.jornadas_profissionais jp
        WHERE jp.profissional_id = v_prof.id
          AND jp.dia_semana = v_dia_semana
          AND jp.ativo = true;

        IF NOT FOUND THEN
            CONTINUE;
        END IF;

        v_limite_inicio := GREATEST(v_horario_barbearia.hora_abertura, v_jornada.hora_inicio);
        v_limite_fim := LEAST(v_horario_barbearia.hora_fechamento, v_jornada.hora_fim);
        v_limite_inicio_minutos := FLOOR(EXTRACT(EPOCH FROM v_limite_inicio) / 60)::INTEGER;
        v_limite_fim_minutos := FLOOR(EXTRACT(EPOCH FROM v_limite_fim) / 60)::INTEGER;
        v_slot_inicio_minutos := v_limite_inicio_minutos;

        -- Minutos inteiros evitam que a soma do horário dê a volta após meia-noite.
        WHILE v_slot_inicio_minutos + v_duracao_total <= v_limite_fim_minutos LOOP
            v_slot_fim_minutos := v_slot_inicio_minutos + v_duracao_total::INTEGER;
            v_slot_atual := make_time(v_slot_inicio_minutos / 60, v_slot_inicio_minutos % 60, 0);
            v_slot_fim := make_time(v_slot_fim_minutos / 60, v_slot_fim_minutos % 60, 0);
            v_valido := true;

            IF v_horario_barbearia.hora_inicio_almoco IS NOT NULL
               AND v_horario_barbearia.hora_fim_almoco IS NOT NULL
               AND v_slot_atual < v_horario_barbearia.hora_fim_almoco
               AND v_slot_fim > v_horario_barbearia.hora_inicio_almoco THEN
                v_valido := false;
            END IF;

            IF v_valido
               AND v_jornada.hora_inicio_pausa IS NOT NULL
               AND v_jornada.hora_fim_pausa IS NOT NULL
               AND v_slot_atual < v_jornada.hora_fim_pausa
               AND v_slot_fim > v_jornada.hora_inicio_pausa THEN
                v_valido := false;
            END IF;

            IF v_valido AND EXISTS (
                SELECT 1
                FROM public.bloqueios_agenda ba
                WHERE ba.barbearia_id = p_barbearia_id
                  AND (ba.profissional_id IS NULL OR ba.profissional_id = v_prof.id)
                  AND ba.inicio < ((p_data + v_slot_fim) AT TIME ZONE 'America/Sao_Paulo')
                  AND ba.fim > ((p_data + v_slot_atual) AT TIME ZONE 'America/Sao_Paulo')
            ) THEN
                v_valido := false;
            END IF;

            IF v_valido AND EXISTS (
                SELECT 1
                FROM public.agendamentos ag
                WHERE ag.profissional_id = v_prof.id
                  AND ag.status NOT IN ('cancelado', 'nao_compareceu')
                  AND ag.inicio_previsto < ((p_data + v_slot_fim) AT TIME ZONE 'America/Sao_Paulo')
                  AND ag.fim_previsto > ((p_data + v_slot_atual) AT TIME ZONE 'America/Sao_Paulo')
            ) THEN
                v_valido := false;
            END IF;

            IF v_valido AND p_data = v_agora_local::DATE
               AND v_slot_atual <= v_agora_local::TIME THEN
                v_valido := false;
            END IF;

            IF v_valido THEN
                horario := to_char(v_slot_atual, 'HH24:MI');
                duracao_minutos := v_duracao_total::INTEGER;
                profissional_id := v_prof.id;
                profissional_nome := v_prof.nome;
                RETURN NEXT;
            END IF;

            v_slot_inicio_minutos := v_slot_inicio_minutos + v_passo_minutos;
        END LOOP;
    END LOOP;
END;
$function$;

-- ============================================================================
-- 7. Permissões
-- ============================================================================

REVOKE ALL ON FUNCTION public.calcular_situacao_assinatura(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.sincronizar_situacao_barbearia(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.atualizar_situacao_assinaturas() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.preservar_suspensao_barbearia() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.bloquear_agendamento_sem_acesso() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.barbearia_pode_operar(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.situacao_assinatura(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.definir_suspensao_barbearia(uuid, boolean) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.calcular_situacao_assinatura(uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.sincronizar_situacao_barbearia(uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.atualizar_situacao_assinaturas() TO service_role;
GRANT EXECUTE ON FUNCTION public.barbearia_pode_operar(uuid) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.situacao_assinatura(uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.definir_suspensao_barbearia(uuid, boolean) TO authenticated, service_role;

-- ============================================================================
-- 8. Rotina periódica e primeira sincronização
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pg_cron WITH SCHEMA pg_catalog;

SELECT cron.schedule(
    'barzzo-situacao-assinaturas',
    '*/15 * * * *',
    'SELECT public.atualizar_situacao_assinaturas()'
);

SELECT public.atualizar_situacao_assinaturas();

-- Task 14, Etapa 2: o acesso pago só muda a partir de fatura confirmada no Mercado Pago.
-- Transições transacionais, idempotentes e independentes da ordem das notificações.

-- ============================================================================
-- 1. Estrutura
-- ============================================================================

ALTER TABLE public.assinaturas
    ADD COLUMN IF NOT EXISTS forma_pagamento TEXT NOT NULL DEFAULT 'cartao'
        CHECK (forma_pagamento IN ('cartao', 'pix')),
    ADD COLUMN IF NOT EXISTS valor_primeira_cobranca NUMERIC(10,2),
    ADD COLUMN IF NOT EXISTS reajuste_pendente BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN IF NOT EXISTS cancelar_no_mp BOOLEAN NOT NULL DEFAULT false;

CREATE UNIQUE INDEX IF NOT EXISTS uq_assinatura_em_andamento_por_barbearia
    ON public.assinaturas (barbearia_id)
    WHERE status IN ('pendente', 'agendada');

ALTER TABLE public.assinaturas_pagamentos
    ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'aprovado'
        CHECK (status IN ('aprovado', 'recusado', 'estornado', 'ignorado')),
    ADD COLUMN IF NOT EXISTS tipo TEXT CHECK (tipo IN ('primeira', 'renovacao', 'upgrade')),
    ADD COLUMN IF NOT EXISTS valor NUMERIC(10,2);

ALTER TABLE public.eventos_webhook_mercadopago
    ALTER COLUMN processado_em DROP NOT NULL,
    ALTER COLUMN processado_em DROP DEFAULT,
    ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'processado'
        CHECK (status IN ('recebido', 'processado', 'erro')),
    ADD COLUMN IF NOT EXISTS erro TEXT,
    ADD COLUMN IF NOT EXISTS recebido_em TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now());

-- ============================================================================
-- 2. Pagamento aprovado
-- ============================================================================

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
        SET status = 'ativa', data_inicio = now(), data_fim = now() + v_meses, carencia_ate = NULL,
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
-- 3. Pagamento recusado
-- ============================================================================

CREATE OR REPLACE FUNCTION public.registrar_recusa_assinatura(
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
BEGIN
    IF NOT public.eh_service_role() THEN
        RAISE EXCEPTION 'Operação restrita ao processamento de pagamentos.';
    END IF;

    SELECT * INTO v_ass FROM public.assinaturas WHERE id = p_assinatura_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Assinatura não encontrada.';
    END IF;

    -- Uma recusa nunca sobrescreve um pagamento já registrado.
    INSERT INTO public.assinaturas_pagamentos (mercado_pago_payment_id, assinatura_id, barbearia_id, status, valor)
    VALUES (p_mp_payment_id, v_ass.id, v_ass.barbearia_id, 'recusado', p_valor)
    ON CONFLICT (mercado_pago_payment_id) DO NOTHING;
    IF NOT FOUND THEN
        RETURN 'repetido';
    END IF;

    IF v_ass.status = 'pendente' THEN
        -- Primeira cobrança ou upgrade recusado: descarta a nova e mantém a anterior.
        UPDATE public.assinaturas
        SET status = 'cancelada', data_cancelamento = now(),
            cancelar_no_mp = (mercado_pago_subscription_id IS NOT NULL), atualizado_em = now()
        WHERE id = v_ass.id;
        RETURN 'descartada';
    END IF;

    IF v_ass.status = 'ativa' AND v_ass.data_fim <= now() + interval '3 days' THEN
        UPDATE public.assinaturas
        SET carencia_ate = data_fim + interval '7 days', atualizado_em = now()
        WHERE id = v_ass.id;
    END IF;

    PERFORM public.sincronizar_situacao_barbearia(v_ass.barbearia_id);
    RETURN 'tolerancia';
END;
$$;

-- ============================================================================
-- 4. Estorno ou contestação
-- ============================================================================

CREATE OR REPLACE FUNCTION public.registrar_estorno_assinatura(p_mp_payment_id text)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_pag public.assinaturas_pagamentos%ROWTYPE;
    v_atual boolean;
BEGIN
    IF NOT public.eh_service_role() THEN
        RAISE EXCEPTION 'Operação restrita ao processamento de pagamentos.';
    END IF;

    SELECT * INTO v_pag FROM public.assinaturas_pagamentos
    WHERE mercado_pago_payment_id = p_mp_payment_id FOR UPDATE;
    IF NOT FOUND THEN
        RETURN 'desconhecido';
    END IF;
    IF v_pag.status <> 'aprovado' THEN
        RETURN 'repetido';
    END IF;

    -- Só encerra o acesso quando o pagamento estornado é o do período atual.
    v_atual := EXISTS (
        SELECT 1 FROM public.assinaturas a
        WHERE a.id = v_pag.assinatura_id AND a.mercado_pago_payment_id = p_mp_payment_id
    );

    UPDATE public.assinaturas_pagamentos SET status = 'estornado'
    WHERE mercado_pago_payment_id = p_mp_payment_id;

    IF v_atual THEN
        UPDATE public.assinaturas
        SET status = 'vencida', data_fim = LEAST(data_fim, now()), carencia_ate = NULL,
            data_cancelamento = COALESCE(data_cancelamento, now()),
            cancelar_no_mp = (mercado_pago_subscription_id IS NOT NULL), atualizado_em = now()
        WHERE id = v_pag.assinatura_id AND status = 'ativa';
        UPDATE public.barbearias SET recorrencia_ativa = false WHERE id = v_pag.barbearia_id;
        PERFORM public.sincronizar_situacao_barbearia(v_pag.barbearia_id);
    END IF;

    INSERT INTO public.logs_auditoria (barbearia_id, acao, entidade, entidade_id, dados_novos)
    VALUES (v_pag.barbearia_id, 'contestacao_pagamento', 'assinaturas', v_pag.assinatura_id,
            jsonb_build_object('mp_payment_id', p_mp_payment_id, 'encerrou_acesso', v_atual));
    RETURN CASE WHEN v_atual THEN 'encerrada' ELSE 'registrado' END;
END;
$$;

-- ============================================================================
-- 5. Situação da recorrência (altera somente a assinatura informada)
-- ============================================================================

CREATE OR REPLACE FUNCTION public.atualizar_recorrencia_assinatura(
    p_assinatura_id uuid,
    p_status_mp text
)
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
    IF p_status_mp NOT IN ('authorized', 'paused', 'cancelled') THEN
        RETURN 'sem_mudanca';
    END IF;

    SELECT * INTO v_ass FROM public.assinaturas WHERE id = p_assinatura_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Assinatura não encontrada.';
    END IF;

    IF p_status_mp = 'cancelled' THEN
        UPDATE public.assinaturas
        SET status = CASE WHEN status IN ('pendente', 'agendada') THEN 'cancelada' ELSE status END,
            data_cancelamento = COALESCE(data_cancelamento, now()),
            cancelar_no_mp = false, atualizado_em = now()
        WHERE id = v_ass.id;
    END IF;

    IF v_ass.status IN ('ativa', 'agendada') THEN
        UPDATE public.barbearias
        SET recorrencia_ativa = (p_status_mp = 'authorized' AND v_ass.data_cancelamento IS NULL),
            atualizado_em = now()
        WHERE id = v_ass.barbearia_id;
    END IF;

    PERFORM public.sincronizar_situacao_barbearia(v_ass.barbearia_id);
    RETURN p_status_mp;
END;
$$;

-- ============================================================================
-- 6. RPC antiga (ainda chamada pela Edge Function): deixa de ativar sem pagamento
-- ============================================================================

CREATE OR REPLACE FUNCTION public.processar_confirmacao_pagamento_assinatura(
    p_barbearia_id uuid,
    p_plano_id uuid,
    p_ciclo text,
    p_valor numeric,
    p_mp_payment_id text DEFAULT NULL,
    p_mp_subscription_id text DEFAULT NULL,
    p_mp_referencia_id text DEFAULT NULL,
    p_mp_network_transaction_id text DEFAULT NULL,
    p_mp_network_transaction_link_id text DEFAULT NULL,
    p_mp_subscription_sequence integer DEFAULT 1,
    p_assinatura_id uuid DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_id uuid;
BEGIN
    IF NOT public.eh_service_role() THEN
        RAISE EXCEPTION 'Operação restrita ao processamento de pagamentos.';
    END IF;

    SELECT a.id INTO v_id FROM public.assinaturas a
    WHERE a.barbearia_id = p_barbearia_id
      AND (a.id = p_assinatura_id OR a.mercado_pago_subscription_id = p_mp_subscription_id)
    ORDER BY (a.id = p_assinatura_id) DESC NULLS LAST, a.criado_em DESC
    LIMIT 1;

    IF v_id IS NOT NULL AND p_mp_payment_id IS NOT NULL THEN
        PERFORM public.registrar_pagamento_assinatura(v_id, p_mp_payment_id, p_valor);
    END IF;
    RETURN v_id;
END;
$$;

-- ============================================================================
-- 7. Permissões: somente o backend
-- ============================================================================

REVOKE ALL ON FUNCTION public.registrar_pagamento_assinatura(uuid, text, numeric) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.registrar_recusa_assinatura(uuid, text, numeric) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.registrar_estorno_assinatura(text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.atualizar_recorrencia_assinatura(uuid, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.processar_confirmacao_pagamento_assinatura(uuid, uuid, text, numeric, text, text, text, text, text, integer, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.registrar_pagamento_assinatura(uuid, text, numeric) TO service_role;
GRANT EXECUTE ON FUNCTION public.registrar_recusa_assinatura(uuid, text, numeric) TO service_role;
GRANT EXECUTE ON FUNCTION public.registrar_estorno_assinatura(text) TO service_role;
GRANT EXECUTE ON FUNCTION public.atualizar_recorrencia_assinatura(uuid, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.processar_confirmacao_pagamento_assinatura(uuid, uuid, text, numeric, text, text, text, text, text, integer, uuid) TO service_role;

-- ============================================================================
-- 8. Conciliação periódica pela Edge Function (também no DEV)
-- ============================================================================

-- A URL da função (BARZZO_CONCILIACAO_URL) é cadastrada no Vault por ambiente.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM vault.secrets WHERE name = 'BARZZO_CONCILIACAO_SECRET') THEN
    PERFORM vault.create_secret(
      replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', ''),
      'BARZZO_CONCILIACAO_SECRET',
      'Segredo interno da rotina de conciliação de assinaturas.'
    );
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.obter_configuracao_conciliacao()
RETURNS jsonb
LANGUAGE sql
SECURITY DEFINER
SET search_path = pg_catalog, public, vault
AS $$
  SELECT COALESCE(jsonb_object_agg(name, decrypted_secret), '{}'::jsonb)
  FROM vault.decrypted_secrets
  WHERE name = 'BARZZO_CONCILIACAO_SECRET';
$$;

CREATE OR REPLACE FUNCTION public.disparar_conciliacao_assinaturas()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, net, vault
AS $$
DECLARE
  v_url text;
  v_segredo text;
BEGIN
  SELECT decrypted_secret INTO v_url FROM vault.decrypted_secrets WHERE name = 'BARZZO_CONCILIACAO_URL' LIMIT 1;
  SELECT decrypted_secret INTO v_segredo FROM vault.decrypted_secrets WHERE name = 'BARZZO_CONCILIACAO_SECRET' LIMIT 1;
  IF v_url IS NULL OR v_segredo IS NULL THEN
    RAISE WARNING 'Conciliação não disparada: configuração do Vault ausente.';
    RETURN;
  END IF;

  PERFORM net.http_post(
    url := v_url,
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-barzzo-webhook-secret', v_segredo),
    body := jsonb_build_object('acao', 'rotina'),
    timeout_milliseconds := 60000
  );
END;
$$;

REVOKE ALL ON FUNCTION public.obter_configuracao_conciliacao() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.disparar_conciliacao_assinaturas() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.obter_configuracao_conciliacao() TO service_role;
GRANT EXECUTE ON FUNCTION public.disparar_conciliacao_assinaturas() TO service_role;

SELECT cron.schedule(
  'barzzo-conciliacao-assinaturas',
  '7 * * * *',
  'SELECT public.disparar_conciliacao_assinaturas()'
);

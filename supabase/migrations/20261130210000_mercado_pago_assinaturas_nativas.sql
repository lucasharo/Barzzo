-- O Mercado Pago passa a controlar as recorrências e o cofre dos cartões.
-- A tabela local mantém o ciclo de acesso e reconcilia as faturas recebidas por webhook.

ALTER TABLE public.assinaturas DROP CONSTRAINT IF EXISTS assinaturas_status_check;
ALTER TABLE public.assinaturas
  ADD CONSTRAINT assinaturas_status_check
  CHECK (status IN ('trial', 'pendente', 'ativa', 'vencida', 'suspensa', 'cancelada'));

DROP FUNCTION IF EXISTS public.processar_confirmacao_pagamento_assinatura(UUID, UUID, TEXT, NUMERIC, TEXT, TEXT, TEXT, TEXT, TEXT, INTEGER);

CREATE OR REPLACE FUNCTION public.processar_confirmacao_pagamento_assinatura(
  p_barbearia_id UUID,
  p_plano_id UUID,
  p_ciclo TEXT,
  p_valor NUMERIC,
  p_mp_payment_id TEXT DEFAULT NULL,
  p_mp_subscription_id TEXT DEFAULT NULL,
  p_mp_referencia_id TEXT DEFAULT NULL,
  p_mp_network_transaction_id TEXT DEFAULT NULL,
  p_mp_network_transaction_link_id TEXT DEFAULT NULL,
  p_mp_subscription_sequence INTEGER DEFAULT 1,
  p_assinatura_id UUID DEFAULT NULL
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
DECLARE
  v_assinatura_id UUID;
  v_payment_id TEXT;
  v_data_fim TIMESTAMPTZ;
  v_meses INTEGER := CASE WHEN p_ciclo = 'semestral' THEN 6 ELSE 1 END;
BEGIN
  IF NOT public.eh_service_role() THEN
    RAISE EXCEPTION 'Operação restrita ao processamento de pagamentos.';
  END IF;

  IF p_mp_payment_id IS NOT NULL THEN
    SELECT id INTO v_assinatura_id
    FROM public.assinaturas
    WHERE mercado_pago_payment_id = p_mp_payment_id;
    IF FOUND THEN RETURN v_assinatura_id; END IF;
  END IF;

  IF p_assinatura_id IS NOT NULL THEN
    SELECT id, mercado_pago_payment_id, data_fim
      INTO v_assinatura_id, v_payment_id, v_data_fim
    FROM public.assinaturas
    WHERE id = p_assinatura_id AND barbearia_id = p_barbearia_id AND status IN ('pendente', 'ativa')
    FOR UPDATE;

    IF FOUND THEN
      UPDATE public.assinaturas
      SET status = 'ativa',
          mercado_pago_subscription_id = COALESCE(p_mp_subscription_id, mercado_pago_subscription_id),
          mercado_pago_payment_id = COALESCE(p_mp_payment_id, mercado_pago_payment_id),
          mercado_pago_referencia_id = COALESCE(p_mp_referencia_id, mercado_pago_referencia_id),
          mercado_pago_network_transaction_id = COALESCE(p_mp_network_transaction_id, mercado_pago_network_transaction_id),
          mercado_pago_network_transaction_link_id = COALESCE(p_mp_network_transaction_link_id, mercado_pago_network_transaction_link_id),
          data_fim = CASE
            WHEN status = 'pendente' THEN timezone('utc'::text, now()) + (v_meses || ' months')::INTERVAL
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

      UPDATE public.barbearias
      SET status_assinatura = 'ativo', atualizado_em = timezone('utc'::text, now())
      WHERE id = p_barbearia_id;
      RETURN v_assinatura_id;
    END IF;
  END IF;

  IF p_mp_subscription_id IS NOT NULL THEN
    SELECT id, mercado_pago_payment_id, data_fim
      INTO v_assinatura_id, v_payment_id, v_data_fim
    FROM public.assinaturas
    WHERE mercado_pago_subscription_id = p_mp_subscription_id AND status = 'ativa'
    ORDER BY criado_em DESC
    LIMIT 1
    FOR UPDATE;

    IF FOUND THEN
        UPDATE public.assinaturas
        SET mercado_pago_payment_id = p_mp_payment_id,
            mercado_pago_referencia_id = COALESCE(p_mp_referencia_id, mercado_pago_referencia_id),
            mercado_pago_network_transaction_id = COALESCE(p_mp_network_transaction_id, mercado_pago_network_transaction_id),
            mercado_pago_network_transaction_link_id = COALESCE(p_mp_network_transaction_link_id, mercado_pago_network_transaction_link_id),
            mercado_pago_subscription_sequence = CASE
              WHEN v_payment_id IS NULL THEN GREATEST(COALESCE(mercado_pago_subscription_sequence, 1), 1)
              ELSE COALESCE(mercado_pago_subscription_sequence, 1) + 1
            END,
            data_fim = CASE
              WHEN v_payment_id IS NULL THEN data_fim
              ELSE GREATEST(data_fim, timezone('utc'::text, now())) + (v_meses || ' months')::INTERVAL
            END,
            atualizado_em = timezone('utc'::text, now())
        WHERE id = v_assinatura_id;
      END IF;

      UPDATE public.barbearias
      SET status_assinatura = 'ativo', atualizado_em = timezone('utc'::text, now())
      WHERE id = p_barbearia_id;
      RETURN v_assinatura_id;
    END IF;
  END IF;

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

  UPDATE public.barbearias
  SET status_assinatura = 'ativo', atualizado_em = timezone('utc'::text, now())
  WHERE id = p_barbearia_id;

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

REVOKE EXECUTE ON FUNCTION public.processar_confirmacao_pagamento_assinatura(UUID, UUID, TEXT, NUMERIC, TEXT, TEXT, TEXT, TEXT, TEXT, INTEGER, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.processar_confirmacao_pagamento_assinatura(UUID, UUID, TEXT, NUMERIC, TEXT, TEXT, TEXT, TEXT, TEXT, INTEGER, UUID) TO service_role;

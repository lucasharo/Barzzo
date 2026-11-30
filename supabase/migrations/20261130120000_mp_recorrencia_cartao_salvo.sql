-- Persiste os identificadores da cadeia de pagamentos usados nas cobranças MIT.
ALTER TABLE public.assinaturas
  ADD COLUMN IF NOT EXISTS mercado_pago_referencia_id TEXT,
  ADD COLUMN IF NOT EXISTS mercado_pago_network_transaction_id TEXT,
  ADD COLUMN IF NOT EXISTS mercado_pago_network_transaction_link_id TEXT,
  ADD COLUMN IF NOT EXISTS mercado_pago_subscription_sequence INTEGER NOT NULL DEFAULT 1;

DROP FUNCTION IF EXISTS public.processar_confirmacao_pagamento_assinatura(UUID, UUID, TEXT, NUMERIC, TEXT, TEXT);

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
  p_mp_subscription_sequence INTEGER DEFAULT 1
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
DECLARE
  v_assinatura_id UUID;
  v_meses_adicionar INTEGER;
  v_data_inicio TIMESTAMPTZ := timezone('utc'::text, now());
  v_data_fim TIMESTAMPTZ;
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

  -- O ID de preapproval identifica uma assinatura única; IDs das cobranças
  -- recorrentes identificam faturas diferentes dentro da mesma assinatura.
  IF p_mp_subscription_id IS NOT NULL AND p_mp_payment_id IS NULL THEN
    SELECT id INTO v_assinatura_id
    FROM public.assinaturas
    WHERE mercado_pago_subscription_id = p_mp_subscription_id AND status = 'ativa';
    IF FOUND THEN RETURN v_assinatura_id; END IF;
  END IF;

  IF p_ciclo = 'semestral' THEN
    v_meses_adicionar := 6;
  ELSE
    v_meses_adicionar := 1;
  END IF;
  v_data_fim := v_data_inicio + (v_meses_adicionar || ' months')::INTERVAL;

  INSERT INTO public.assinaturas (
    barbearia_id, plano_id, ciclo, status, data_inicio, data_fim,
    mercado_pago_payment_id, mercado_pago_subscription_id, valor,
    mercado_pago_referencia_id, mercado_pago_network_transaction_id,
    mercado_pago_network_transaction_link_id, mercado_pago_subscription_sequence
  ) VALUES (
    p_barbearia_id, p_plano_id, p_ciclo, 'ativa', v_data_inicio, v_data_fim,
    p_mp_payment_id, p_mp_subscription_id, p_valor,
    p_mp_referencia_id, p_mp_network_transaction_id,
    p_mp_network_transaction_link_id, GREATEST(COALESCE(p_mp_subscription_sequence, 1), 1)
  ) RETURNING id INTO v_assinatura_id;

  UPDATE public.barbearias
  SET status_assinatura = 'ativo', atualizado_em = v_data_inicio
  WHERE id = p_barbearia_id;

  INSERT INTO public.logs_auditoria (
    usuario_id, barbearia_id, acao, entidade, entidade_id, dados_novos
  ) VALUES (
    auth.uid(), p_barbearia_id, 'ativar_assinatura', 'assinaturas', v_assinatura_id,
    jsonb_build_object(
      'plano_id', p_plano_id, 'ciclo', p_ciclo, 'valor', p_valor,
      'mp_payment_id', p_mp_payment_id, 'mp_subscription_id', p_mp_subscription_id,
      'mp_referencia_id', p_mp_referencia_id, 'data_fim', v_data_fim
    )
  );

  RETURN v_assinatura_id;
END;
$function$;

REVOKE EXECUTE ON FUNCTION public.processar_confirmacao_pagamento_assinatura(UUID, UUID, TEXT, NUMERIC, TEXT, TEXT, TEXT, TEXT, TEXT, INTEGER) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.processar_confirmacao_pagamento_assinatura(UUID, UUID, TEXT, NUMERIC, TEXT, TEXT, TEXT, TEXT, TEXT, INTEGER) TO service_role;

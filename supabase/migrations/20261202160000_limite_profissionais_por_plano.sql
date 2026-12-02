-- Limite de profissionais por plano (regra aprovada na Task 14), garantido no banco:
-- Solo 1, Pro 5, Growth 15 somando matriz e filiais, Rede sem limite (limites em planos.limite_profissionais).
-- Vale o plano da assinatura ativa ou, durante o teste, o plano escolhido no cadastro (Pro nas barbearias antigas).
--
-- Contagem: profissionais ativos da rede inteira (matriz + filiais). A mesma pessoa em matriz e filial
-- conta uma vez, e o dono ativo conta como profissional. Só barra quem entra (cadastro novo ou
-- reativação): quem já está acima do limite não é desativado, apenas não entram novos.
-- Criações simultâneas são serializadas travando a matriz.

CREATE OR REPLACE FUNCTION public.validar_limite_profissionais()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_raiz uuid;
    v_nome text;
    v_limite integer;
    v_chave text;
    v_total integer;
BEGIN
    -- Só conta quem passa a ficar ativo.
    IF NEW.ativo IS NOT TRUE THEN
        RETURN NEW;
    END IF;
    IF TG_OP = 'UPDATE' AND OLD.ativo IS TRUE THEN
        RETURN NEW;
    END IF;

    SELECT COALESCE(b.matriz_id, b.id) INTO v_raiz
    FROM public.barbearias b WHERE b.id = NEW.barbearia_id;
    IF v_raiz IS NULL THEN
        RETURN NEW;
    END IF;

    -- Serializa cadastros simultâneos da mesma rede.
    PERFORM 1 FROM public.barbearias WHERE id = v_raiz FOR UPDATE;

    SELECT p.nome, p.limite_profissionais INTO v_nome, v_limite
    FROM public.calcular_situacao_assinatura(NEW.barbearia_id) s
    JOIN public.planos p ON p.id = s.plano_id;

    -- Sem plano vigente (acesso bloqueado, tratado em outro ponto) ou plano ilimitado.
    IF NOT FOUND OR v_limite IS NULL THEN
        RETURN NEW;
    END IF;

    v_chave := COALESCE(NEW.usuario_id::text, NEW.id::text);

    -- A mesma pessoa já ativa em outra unidade da rede não ocupa uma vaga nova.
    IF EXISTS (
        SELECT 1
        FROM public.profissionais pr
        JOIN public.barbearias b ON b.id = pr.barbearia_id
        WHERE COALESCE(b.matriz_id, b.id) = v_raiz
          AND pr.ativo = true
          AND pr.id IS DISTINCT FROM NEW.id
          AND COALESCE(pr.usuario_id::text, pr.id::text) = v_chave
    ) THEN
        RETURN NEW;
    END IF;

    SELECT COUNT(DISTINCT COALESCE(pr.usuario_id::text, pr.id::text)) INTO v_total
    FROM public.profissionais pr
    JOIN public.barbearias b ON b.id = pr.barbearia_id
    WHERE COALESCE(b.matriz_id, b.id) = v_raiz
      AND pr.ativo = true
      AND pr.id IS DISTINCT FROM NEW.id;

    IF v_total >= v_limite THEN
        RAISE EXCEPTION 'O % permite até % profissional(is) e o limite já foi atingido. Faça upgrade do plano para adicionar mais profissionais.',
            v_nome, v_limite;
    END IF;

    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trigger_validar_limite_profissionais ON public.profissionais;
CREATE TRIGGER trigger_validar_limite_profissionais
    BEFORE INSERT OR UPDATE OF ativo ON public.profissionais
    FOR EACH ROW EXECUTE FUNCTION public.validar_limite_profissionais();

REVOKE ALL ON FUNCTION public.validar_limite_profissionais() FROM PUBLIC, anon, authenticated;

import * as React from "react";
import { Link } from "react-router-dom";
import {
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  CardDescription,
  AlertaTemporizado,
  AlertDescription,
  Alert,
  LoadingSpinner,
  Modal,
} from "@barzzo/ui";
import { MercadoPagoCardForm } from "../../components/MercadoPagoCardForm";
import { criarClienteSupabaseBrowser } from "@barzzo/supabase";
import { obterMembroAtual } from "../../lib/unidade-atual";
import { chamarApi } from "../../lib/api";
import type { Barbearia, Plano, Assinatura, CicloAssinatura } from "@barzzo/tipos";
import { verificarAcessoPlano, calcularPrecoMensalEquivalente, calcularEconomiaCiclo, MESES_POR_CICLO } from "@barzzo/dominio";
import { traduzirErro, formatarData } from "@barzzo/utilitarios";
import {
  CreditCard,
  Check,
  ShieldCheck,
  Clock,
  Store,
  ArrowUpRight,
  AlertCircle,
  Users,
  Ban,
  RefreshCw,
} from "lucide-react";

export default function PaginaAssinaturaParceiro() {
  const [carregando, setCarregando] = React.useState(true);
  const [barbearia, setBarbearia] = React.useState<Barbearia | null>(null);
  const [emailPagador, setEmailPagador] = React.useState("");
  const [planos, setPlanos] = React.useState<Plano[]>([]);
  const [assinaturaAtual, setAssinaturaAtual] = React.useState<Assinatura | null>(null);
  const [ciclo, setCiclo] = React.useState<CicloAssinatura>("semestral");
  const [processando, setProcessando] = React.useState(false);
  const [sucesso, setSucesso] = React.useState<string | null>(null);
  const [erro, setErro] = React.useState<string | null>(null);
  const [erroPagamento, setErroPagamento] = React.useState<string | null>(null);
  const [erroTroca, setErroTroca] = React.useState<string | null>(null);

  // Modais
  const [planoAlvo, setPlanoAlvo] = React.useState<Plano | null>(null);
  const [modalUpgradeAberto, setModalUpgradeAberto] = React.useState(false);
  const [modalCancelarAberto, setModalCancelarAberto] = React.useState(false);
  const [modalTrocarCartaoAberto, setModalTrocarCartaoAberto] = React.useState(false);
  const [modalReativarAberto, setModalReativarAberto] = React.useState(false);
  const [modalDesistirAberto, setModalDesistirAberto] = React.useState(false);
  const [erroReativacao, setErroReativacao] = React.useState<string | null>(null);

  const formatarMoeda = (val: number) =>
    new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(val || 0);

  const calcularDiasRestantes = (dataFim?: string | null) => {
    if (!dataFim) return 0;
    const diff = new Date(dataFim).getTime() - new Date().getTime();
    return Math.max(0, Math.ceil(diff / (1000 * 60 * 60 * 24)));
  };

  const carregarDados = React.useCallback(async () => {
    try {
      setCarregando(true);
      setErro(null);
      const supabase = criarClienteSupabaseBrowser();
      const {
        data: { session },
      } = await supabase.auth.getSession();

      if (!session) return;

      // 1. Obter barbearia
      const { data: membro } = await obterMembroAtual(supabase, session.user.id, "barbearia_id, papel");

      if (!membro?.barbearia_id) {
        setBarbearia(null);
        return;
      }

      const { data: bDb } = await supabase
        .from("barbearias")
        .select("*")
        .eq("id", membro.barbearia_id)
        .single();

      if (bDb) setBarbearia(bDb as Barbearia);

      // 2. Carregar planos ativos ordenados
      const { data: planosDb } = await (supabase.from("planos") as any)
        .select("*")
        .eq("ativo", true)
        .order("ordem", { ascending: true });

      if (planosDb && planosDb.length > 0) {
        setPlanos(planosDb as Plano[]);
      }

      // 3. Carregar assinatura atual se existir
      const { data: assDb } = await (supabase.from("assinaturas") as any)
        .select("*, planos(*)")
        .eq("barbearia_id", (bDb as Barbearia | null)?.matriz_id ?? membro.barbearia_id)
        .eq("status", "ativa")
        .order("criado_em", { ascending: false })
        .limit(1)
        .maybeSingle();

      setAssinaturaAtual(assDb ? (assDb as Assinatura) : null);
    } catch {
      setErro("Falha ao carregar planos e assinatura.");
    } finally {
      setCarregando(false);
    }
  }, []);

  React.useEffect(() => {
    carregarDados();
  }, [carregarDados]);

  // E-mail do titular usado pelo Mercado Pago (no DEV é o comprador de teste).
  React.useEffect(() => {
    if (!barbearia?.id) return;
    chamarApi(`/api/verificar-assinatura?barbearia_id=${encodeURIComponent(barbearia.id)}`)
      .then((resposta) => resposta.json())
      .then((dados) => setEmailPagador(String(dados.email_pagador || "")))
      .catch(() => setEmailPagador(""));
  }, [barbearia?.id]);

  // 1. Assinar ou fazer upgrade: sempre com o cartão digitado no formulário seguro
  async function lidarComNovoCartaoParaAssinatura(cardToken: string, paymentMethodId: string) {
    if (!barbearia || !planoAlvo) return;
    try {
      setProcessando(true);
      setErroPagamento(null);
      const response = await chamarApi("/api/assinar-com-cartao", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          barbearia_id: barbearia.id,
          plano_identificador: planoAlvo.identificador,
          ciclo,
          card_token: cardToken,
          payment_method_id: paymentMethodId,
        }),
      });
      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.error || "Não foi possível concluir a assinatura.");
      }

      setSucesso(data.mensagem || "Plano ativado com sucesso! A renovação automática está ativa.");
      setModalUpgradeAberto(false);
      await carregarDados();
    } catch (err: any) {
      setErroPagamento(traduzirErro(err, "Não foi possível concluir a assinatura. Confira os dados do cartão e tente novamente."));
    } finally {
      setProcessando(false);
    }
  }

  // 2. Trocar o cartão que renova a assinatura, sem cobrança
  async function lidarComTrocarCartaoRenovacao(cardToken: string, paymentMethodId: string) {
    if (!barbearia) return;
    try {
      setProcessando(true);
      setErroTroca(null);
      const response = await chamarApi("/api/trocar-cartao-renovacao", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          barbearia_id: barbearia.id,
          card_token: cardToken,
          payment_method_id: paymentMethodId,
        }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Não foi possível trocar o cartão.");
      setSucesso(
        data.cartao?.final
          ? `Cartão da renovação alterado para o final ${data.cartao.final}.`
          : "Cartão da renovação alterado."
      );
      setModalTrocarCartaoAberto(false);
      await carregarDados();
    } catch (err: any) {
      setErroTroca(traduzirErro(err, "Não foi possível trocar o cartão da renovação."));
    } finally {
      setProcessando(false);
    }
  }

  // 3. Reativar a renovação de uma assinatura cancelada que ainda está no período pago
  async function lidarComReativarRenovacao(cardToken: string, paymentMethodId: string) {
    if (!barbearia) return;
    try {
      setProcessando(true);
      setErroReativacao(null);
      const response = await chamarApi("/api/reativar-assinatura", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          barbearia_id: barbearia.id,
          card_token: cardToken,
          payment_method_id: paymentMethodId,
        }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Não foi possível reativar a renovação.");
      setSucesso(data.mensagem || "Renovação reativada.");
      setModalReativarAberto(false);
      await carregarDados();
    } catch (err: any) {
      setErroReativacao(traduzirErro(err, "Não foi possível reativar a renovação."));
    } finally {
      setProcessando(false);
    }
  }

  // 4. Desistir da contratação no prazo de 7 dias, com devolução integral
  async function lidarComDesistirAssinatura() {
    if (!barbearia) return;
    try {
      setProcessando(true);
      setErro(null);
      const response = await chamarApi("/api/desistir-assinatura", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ barbearia_id: barbearia.id }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Não foi possível concluir a desistência.");
      setSucesso(data.mensagem || "Assinatura cancelada.");
      setModalDesistirAberto(false);
      await carregarDados();
    } catch (err: any) {
      setErro(traduzirErro(err, "Não foi possível concluir a desistência."));
    } finally {
      setProcessando(false);
    }
  }

  // 5. Cancelar a renovação automática
  async function lidarComCancelarAssinatura() {
    if (!barbearia) return;

    try {
      setProcessando(true);
      setErro(null);
      setSucesso(null);

      const resp = await chamarApi("/api/cancelar-assinatura", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ barbearia_id: barbearia.id }),
      });

      const data = await resp.json();
      if (!resp.ok) {
        throw new Error(data.error || "Erro ao solicitar cancelamento.");
      }

      setSucesso(
        data.data_limite
          ? `Renovação automática desativada. Seu acesso permanecerá 100% liberado até ${formatarData(data.data_limite)}.`
          : "Renovação automática desativada com sucesso."
      );
      setModalCancelarAberto(false);
      await carregarDados();
    } catch (err: any) {
      setErro(traduzirErro(err, "Falha ao cancelar a renovação da assinatura."));
    } finally {
      setProcessando(false);
    }
  }

  if (carregando) {
    return (
      <div className="flex-1 max-w-xl mx-auto py-20 flex flex-col items-center justify-center gap-3">
        <LoadingSpinner tamanho="lg" className="text-[#B45A2B]" />
        <p className="text-sm opacity-70">Carregando planos e assinatura...</p>
      </div>
    );
  }

  // Filial: o plano e a cobrança são da matriz.
  if (barbearia?.matriz_id) {
    return (
      <div className="flex-1 max-w-xl mx-auto py-16 flex flex-col items-center text-center gap-5">
        <Store className="h-12 w-12 text-[#B45A2B]" />
        <h1 className="text-2xl font-bold">Esta unidade é uma filial</h1>
        <p className="text-sm opacity-75">
          {barbearia.nome} está incluída na assinatura da matriz
          {assinaturaAtual?.planos?.nome ? ` (plano ${assinaturaAtual.planos.nome})` : ""}. Para ver ou alterar o plano,
          troque para a matriz.
        </p>
        <Link to="/unidades">
          <Button variante="principal" tamanho="md">Ver unidades da rede</Button>
        </Link>
      </div>
    );
  }

  if (!barbearia) {
    return (
      <div className="flex-1 max-w-md mx-auto py-16 flex flex-col items-center text-center gap-6">
        <Store className="h-12 w-12 text-[#B45A2B]" />
        <h1 className="text-2xl font-bold">Nenhuma Barbearia Encontrada</h1>
        <p className="text-sm opacity-70">
          Você precisa criar uma barbearia para gerenciar planos de assinatura.
        </p>
        <Link to="/onboarding">
          <Button variante="principal" tamanho="lg">
            Iniciar Onboarding
          </Button>
        </Link>
      </div>
    );
  }

  const emTrial =
    barbearia.status_assinatura === "trial" &&
    verificarAcessoPlano("trial", barbearia.trial_fim).acessoPermitido;
  const ativa = barbearia.status_assinatura === "ativa" || barbearia.status_assinatura === "ativo";
  const diasRestantes = calcularDiasRestantes(assinaturaAtual?.data_fim || barbearia.trial_fim);
  // Durante o teste, o plano atual é o escolhido no cadastro (barbearias antigas: Pro).
  const planoDoTesteId = barbearia.plano_trial_id || planos.find((p) => p.identificador === "pro")?.id;
  const planoAtualId = assinaturaAtual?.plano_id || (emTrial ? planoDoTesteId : null);
  const planoAtual = planos.find((p) => p.id === planoAtualId);
  const ordemAtual = planoAtual?.ordem ?? 0;

  const precoDoCiclo = (plano: Plano, c: CicloAssinatura) =>
    c === "anual" ? plano.preco_anual : c === "semestral" ? plano.preco_semestral : plano.preco_mensal;
  const nomeDoCiclo = (c: CicloAssinatura) => (c === "anual" ? "Anual" : c === "semestral" ? "Semestral" : "Mensal");
  const textoMeses = (c: CicloAssinatura) => `${MESES_POR_CICLO[c]} meses`;

  const precoNovoPlano = planoAlvo ? precoDoCiclo(planoAlvo, ciclo) : 0;

  let creditoRestante = 0;
  if (assinaturaAtual && ativa && planoAlvo && planoAlvo.id !== assinaturaAtual.plano_id) {
    const diasTotais = assinaturaAtual.ciclo === "anual" ? 365 : assinaturaAtual.ciclo === "semestral" ? 180 : 30;
    const valorDiario = Number(assinaturaAtual.valor) / diasTotais;
    creditoRestante = Math.min(
      Number(assinaturaAtual.valor),
      Math.max(0, Number((valorDiario * diasRestantes).toFixed(2)))
    );
  }
  const valorFinalACobrar = Math.max(0.01, Number((precoNovoPlano - creditoRestante).toFixed(2)));

  // Arrependimento: 7 dias a partir da contratação (CDC, art. 49).
  const dentroPrazoDesistencia = assinaturaAtual
    ? Date.now() - new Date(assinaturaAtual.criado_em).getTime() <= 7 * 24 * 60 * 60 * 1000
    : false;
  const renovacaoCancelada = Boolean(assinaturaAtual?.data_cancelamento) && !barbearia.recorrencia_ativa;
  const cartaoRenovacao = barbearia.mercado_pago_card_last_four
    ? `${barbearia.mercado_pago_card_brand || "Cartão"} final ${barbearia.mercado_pago_card_last_four}`
    : null;

  return (
    <div data-mp-subscriptions-page="without-plan-authorized" className="flex flex-col gap-8 pb-12 max-w-5xl mx-auto">
      {erro && (
        <AlertaTemporizado variante="erro" duracaoMs={6000} aoExpirar={() => setErro(null)}>
          <AlertDescription>{erro}</AlertDescription>
        </AlertaTemporizado>
      )}

      {sucesso && (
        <AlertaTemporizado variante="sucesso" duracaoMs={6000} aoExpirar={() => setSucesso(null)}>
          <AlertDescription>{sucesso}</AlertDescription>
        </AlertaTemporizado>
      )}

      {/* Cabeçalho */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-2xl md:text-3xl font-extrabold tracking-tight">Planos & Assinatura</h1>
            <span
              className={`text-xs px-2.5 py-0.5 rounded-full font-bold uppercase ${
                ativa
                  ? "bg-[#16A34A]/10 text-[#16A34A] border border-[#16A34A]/20"
                  : emTrial
                  ? "bg-[#B45A2B]/10 text-[#B45A2B] border border-[#B45A2B]/20"
                  : "bg-[#DC2626]/10 text-[#DC2626] border border-[#DC2626]/20"
              }`}
            >
              {ativa ? "Assinatura Ativa" : emTrial ? "Período de Testes (30 dias)" : "Vencida"}
            </span>
          </div>
          <p className="text-sm opacity-70 mt-1">
            Gerencie seu plano com renovação automática contínua e assinatura segura via cartão de crédito.
          </p>
        </div>

        {/* Card Resumo do Status Atual */}
        <div className="p-4 rounded-xl border border-neutral-200/80 dark:border-neutral-800 bg-neutral-50 dark:bg-neutral-900/50 flex items-center gap-3">
          <Clock className="h-5 w-5 text-[#B45A2B]" />
          <div className="text-xs">
            {emTrial ? (
              <>
                <strong className="block font-bold text-sm">
                  {diasRestantes} dia(s) restantes de teste
                </strong>
                <span>Válido até {formatarData(barbearia.trial_fim)}</span>
              </>
            ) : ativa && assinaturaAtual ? (
              <>
                <strong className="block font-bold text-sm">
                  {assinaturaAtual.planos?.nome || "Plano Ativo"} ({assinaturaAtual.ciclo === "semestral" ? "Semestral" : assinaturaAtual.ciclo === "anual" ? "Anual" : "Mensal"})
                </strong>
                <span>
                  {barbearia.recorrencia_ativa
                    ? `Próxima renovação automática em ${formatarData(assinaturaAtual.data_fim)}`
                    : `Vigência até ${formatarData(assinaturaAtual.data_fim)} (Renovação desativada)`}
                </span>
              </>
            ) : (
              <>
                <strong className="block font-bold text-sm text-[#DC2626]">
                  Assinatura Vencida
                </strong>
                <span>Selecione um plano abaixo para reativar seu acesso e agendamentos</span>
              </>
            )}
          </div>
        </div>
      </div>

      {/* Cartão que renova a assinatura */}
      <section className="flex flex-col gap-3" aria-labelledby="cartao-renovacao-titulo">
        <div>
          <h2 id="cartao-renovacao-titulo" className="text-sm font-bold">Cartão da renovação</h2>
          <p className="text-xs opacity-70 mt-1">As cobranças automáticas da assinatura são feitas neste cartão.</p>
        </div>

        <Card camada="primaria" className="p-3 flex items-center gap-3 shadow-none bg-white dark:bg-[#141416]">
          <div className="h-9 w-9 shrink-0 rounded-xl bg-[#EEEEF0] dark:bg-[#1C1C1F] text-[#B45A2B] flex items-center justify-center">
            <CreditCard className="h-4 w-4" aria-hidden="true" />
          </div>
          <div className="min-w-0 flex-1">
            <strong className="text-sm font-bold capitalize">
              {cartaoRenovacao ?? "Nenhum cartão cadastrado"}
            </strong>
            <p className="mt-0.5 text-xs opacity-70">
              {cartaoRenovacao
                ? barbearia.recorrencia_ativa ? "Renovação automática ativa" : "Renovação automática desativada"
                : "Cadastre um cartão ao assinar um plano."}
            </p>
          </div>
          {ativa && renovacaoCancelada && assinaturaAtual && new Date(assinaturaAtual.data_fim) > new Date() && (
            <Button
              variante="fantasma"
              tamanho="sm"
              leftIcon={<RefreshCw className="h-4 w-4" aria-hidden="true" />}
              onClick={() => {
                setErroReativacao(null);
                setModalReativarAberto(true);
              }}
              className="shrink-0 text-xs text-[#B45A2B] font-bold"
            >
              Reativar renovação
            </Button>
          )}
          {ativa && barbearia.recorrencia_ativa && (
            <Button
              variante="fantasma"
              tamanho="sm"
              leftIcon={<RefreshCw className="h-4 w-4" aria-hidden="true" />}
              onClick={() => {
                setErroTroca(null);
                setModalTrocarCartaoAberto(true);
              }}
              className="shrink-0 text-xs text-[#B45A2B] font-bold"
            >
              Trocar cartão
            </Button>
          )}
        </Card>
      </section>

      {/* Alternador de Ciclo: Mensal, Semestral ou Anual */}
      <div className="flex flex-col items-center justify-center gap-3 py-2">
        <div className="p-1 rounded-xl bg-neutral-200 dark:bg-neutral-800 flex items-center gap-1">
          <button
            type="button"
            onClick={() => setCiclo("mensal")}
            className={`px-5 py-2 rounded-lg text-xs font-bold transition-all min-h-[44px] ${
              ciclo === "mensal"
                ? "bg-white dark:bg-neutral-900 text-black dark:text-white shadow-sm"
                : "opacity-60 hover:opacity-100"
            }`}
          >
            Mensal
          </button>
          <button
            type="button"
            onClick={() => setCiclo("semestral")}
            className={`px-5 py-2 rounded-lg text-xs font-bold transition-all min-h-[44px] flex items-center gap-1.5 ${
              ciclo === "semestral"
                ? "bg-[#B45A2B] text-white shadow-sm"
                : "opacity-60 hover:opacity-100"
            }`}
          >
            Semestral
            <span className="text-[10px] px-1.5 py-0.5 rounded bg-white/20 uppercase font-black">
              1 mês grátis
            </span>
          </button>
          <button
            type="button"
            onClick={() => setCiclo("anual")}
            className={`px-5 py-2 rounded-lg text-xs font-bold transition-all min-h-[44px] flex items-center gap-1.5 ${
              ciclo === "anual"
                ? "bg-[#B45A2B] text-white shadow-sm"
                : "opacity-60 hover:opacity-100"
            }`}
          >
            Anual
            <span className="text-[10px] px-1.5 py-0.5 rounded bg-white/20 uppercase font-black">
              2 meses grátis
            </span>
          </button>
        </div>
        <span className="text-xs opacity-60">
          {ciclo === "anual"
            ? "Pagamento a cada 12 meses: você paga 10 mensalidades e ganha 2 meses (17% de economia)"
            : ciclo === "semestral"
            ? "Pagamento a cada 6 meses: você paga 5 mensalidades e ganha 1 mês (17% de economia)"
            : "Cobrança mensal sem fidelidade"}
        </span>
      </div>

      {/* Grade de Planos */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
        {planos.map((plano) => {
          const ehPlanoAtual =
            (ativa && assinaturaAtual?.plano_id === plano.id) ||
            (emTrial && plano.id === planoDoTesteId);
          const ehUpgrade = plano.ordem > ordemAtual;
          const ehDowngrade = plano.ordem < ordemAtual;
          const downgradeBloqueado = ehDowngrade && diasRestantes > 7 && !emTrial;

          const preco = precoDoCiclo(plano, ciclo);
          const precoMesEquivalente = calcularPrecoMensalEquivalente(preco, ciclo);
          const economia = calcularEconomiaCiclo(plano.preco_mensal, preco, ciclo);

          return (
            <Card
              key={plano.id}
              className={`border relative flex flex-col justify-between transition-all ${
                ehPlanoAtual
                  ? "border-[#B45A2B] shadow-md ring-1 ring-[#B45A2B]"
                  : "border-neutral-200/80 dark:border-neutral-800 hover:border-neutral-300 dark:hover:border-neutral-700"
              }`}
            >
              {ehPlanoAtual && (
                <div className="absolute -top-3 left-1/2 -translate-x-1/2 px-3 py-0.5 rounded-full bg-[#B45A2B] text-white text-[10px] font-black uppercase tracking-wider shadow">
                  Seu Plano Atual
                </div>
              )}

              <CardHeader className="pb-4">
                <CardTitle className="text-lg font-bold">{plano.nome}</CardTitle>
                <CardDescription className="text-xs min-h-[36px]">
                  {plano.descricao}
                </CardDescription>

                <div className="mt-4 flex flex-col gap-1">
                  <div className="flex items-baseline gap-1">
                    <span className="text-3xl font-extrabold text-[#B45A2B]">
                      {formatarMoeda(precoMesEquivalente)}
                    </span>
                    <span className="text-xs opacity-60">/mês</span>
                  </div>

                  {ciclo !== "mensal" && (
                    <span className="text-[11px] opacity-60">
                      Total: {formatarMoeda(preco)} por {textoMeses(ciclo)}
                      {economia.economiaTotal > 0 && ` (economia de ${formatarMoeda(economia.economiaTotal)})`}
                    </span>
                  )}
                </div>
              </CardHeader>

              <CardContent className="flex-1 flex flex-col justify-between gap-6 pt-0">
                <div className="flex flex-col gap-2.5 pt-4 border-t border-neutral-200/80 dark:border-neutral-800">
                  <div className="flex items-center gap-2 text-xs font-semibold">
                    <Users className="h-4 w-4 text-[#B45A2B] shrink-0" />
                    <span>
                      {plano.limite_profissionais === null
                        ? "Profissionais Ilimitados"
                        : `Até ${plano.limite_profissionais} profissional(is)`}
                    </span>
                  </div>

                  {plano.recursos?.map((rec, idx) => (
                    <div key={idx} className="flex items-center gap-2 text-xs opacity-80">
                      <Check className="h-4 w-4 text-[#16A34A] shrink-0" />
                      <span>{rec}</span>
                    </div>
                  ))}
                </div>

                <div className="flex flex-col gap-1.5 pt-2">
                  {ehPlanoAtual ? (
                    <div className="flex flex-col gap-2">
                      <div className="p-2.5 rounded-lg bg-neutral-100 dark:bg-neutral-800 text-center text-xs font-semibold opacity-80">
                        {barbearia.recorrencia_ativa
                          ? "Renovação Automática Ativa"
                          : "Vigência em Andamento"}
                      </div>
                      {ativa && dentroPrazoDesistencia && (
                        <button
                          type="button"
                          onClick={() => setModalDesistirAberto(true)}
                          className="text-xs text-[#B45A2B] hover:underline font-medium text-center py-1 transition-colors"
                        >
                          Desistir e receber de volta
                        </button>
                      )}
                      {(barbearia.recorrencia_ativa || ativa) && (
                        <button
                          type="button"
                          onClick={() => setModalCancelarAberto(true)}
                          className="text-xs text-red-600 hover:text-red-700 dark:text-red-400 dark:hover:text-red-300 font-medium hover:underline text-center py-1 transition-colors"
                        >
                          Cancelar assinatura
                        </button>
                      )}
                    </div>
                  ) : ehUpgrade ? (
                    <Button
                      variante="principal"
                      onClick={() => {
                        setPlanoAlvo(plano);
                        setErroPagamento(null);
                        setModalUpgradeAberto(true);
                      }}
                      className="w-full font-bold text-xs min-h-[44px]"
                    >
                      <ArrowUpRight className="mr-1.5 h-4 w-4" />
                      Fazer Upgrade
                    </Button>
                  ) : downgradeBloqueado ? (
                    <div className="flex flex-col gap-1">
                      <Button
                        variante="secundario"
                        disabled
                        className="w-full font-semibold text-xs min-h-[44px] opacity-40 cursor-not-allowed"
                      >
                        <Ban className="mr-1.5 h-4 w-4" />
                        Plano Menor
                      </Button>
                      <span className="text-[10px] text-center text-neutral-500 leading-tight">
                        Disponível nos últimos 7 dias da vigência atual.
                      </span>
                    </div>
                  ) : (
                    <Button
                      variante="secundario"
                      onClick={() => {
                        setPlanoAlvo(plano);
                        setErroPagamento(null);
                        setModalUpgradeAberto(true);
                      }}
                      className="w-full font-bold text-xs min-h-[44px]"
                    >
                      Mudar para este Plano
                    </Button>
                  )}
                </div>
              </CardContent>
            </Card>
          );
        })}
      </div>

      {/* Selo de Segurança e Política Transparente */}
      <div className="p-4 rounded-xl border border-neutral-200/80 dark:border-neutral-800 bg-neutral-50 dark:bg-neutral-900/50 flex flex-col sm:flex-row items-center gap-4 text-xs opacity-75">
        <ShieldCheck className="h-6 w-6 text-[#16A34A] shrink-0" />
        <div className="flex-1">
          <strong className="block font-semibold mb-0.5">Segurança & Pagamentos Transparentes</strong>
          Seus dados de cartão são tokenizados diretamente no cofre seguro do Mercado Pago com criptografia bancária. O valor da assinatura é exclusivo para manutenção do software Barzzo, sem taxas sobre os atendimentos aos seus clientes.
        </div>
      </div>

      {/* MODAL 1: Contratação / Upgrade de Plano */}
      <Modal
        aberto={modalUpgradeAberto && !!planoAlvo}
        aoFechar={() => {
          setModalUpgradeAberto(false);
          setErroPagamento(null);
        }}
        titulo={`Assinar ${planoAlvo?.nome || "Plano"}`}
        descricao={`Ciclo ${nomeDoCiclo(ciclo)} com renovação automática`}
        tamanho="md"
      >
        {planoAlvo && (
          <div className="flex flex-col gap-5">
            {/* Demonstrativo da cobrança inicial e das próximas renovações */}
            <div className="p-4 rounded-xl bg-neutral-100 dark:bg-neutral-800/80 border border-neutral-200 dark:border-neutral-700 flex flex-col gap-2.5 text-xs">
              <div className="flex items-center justify-between">
                <span>Valor integral do ciclo ({nomeDoCiclo(ciclo).toLowerCase()}):</span>
                <span className="font-semibold">{formatarMoeda(precoNovoPlano)}</span>
              </div>

              {creditoRestante > 0 && (
                <div className="flex items-center justify-between text-[#16A34A] font-medium">
                  <span>Crédito proporcional do plano atual:</span>
                  <span>- {formatarMoeda(creditoRestante)}</span>
                </div>
              )}

              <div className="pt-2 border-t border-neutral-200 dark:border-neutral-700 flex items-center justify-between text-sm">
                <strong className="font-bold">Cobrança inicial:</strong>
                <strong className="text-base font-extrabold text-[#B45A2B]">
                  {formatarMoeda(valorFinalACobrar)}
                </strong>
              </div>

              <span className="text-[11px] opacity-60 text-right block">
                Depois, o Mercado Pago renova pelo valor integral a cada {ciclo === "semestral" ? "6 meses" : ciclo === "anual" ? "12 meses" : "mês"}.
              </span>
            </div>

            {erroPagamento && (
              <Alert variante="erro" className="p-3">
                <AlertDescription>{erroPagamento}</AlertDescription>
              </Alert>
            )}

            <div className="p-3.5 rounded-xl bg-neutral-100 dark:bg-neutral-800/60 border border-neutral-200 dark:border-neutral-700 text-xs flex flex-col gap-1">
              <strong className="font-semibold">Direito de desistência</strong>
              <span>Você pode desistir em até 7 dias a partir desta contratação e receber o valor pago de volta.</span>
              <span>Depois desse prazo, não há devolução: o acesso continua até o fim do período pago.</span>
            </div>

            <MercadoPagoCardForm
              idPrefix="assinatura-card"
              amount={valorFinalACobrar}
              cardholderEmail={emailPagador || barbearia.email || ""}
              loading={processando}
              submitLabel={`Assinar e ativar ${formatarMoeda(valorFinalACobrar)}`}
              onToken={(token, paymentMethodId) => lidarComNovoCartaoParaAssinatura(token, paymentMethodId)}
              onCancel={() => setModalUpgradeAberto(false)}
            />
          </div>
        )}
      </Modal>

      {/* MODAL 2: Trocar o cartão da renovação (sem cobrança) */}
      <Modal
        aberto={modalTrocarCartaoAberto}
        aoFechar={() => {
          setModalTrocarCartaoAberto(false);
          setErroTroca(null);
        }}
        titulo="Trocar cartão da renovação"
        descricao="A próxima renovação será cobrada no novo cartão. Nada é cobrado agora."
        tamanho="md"
      >
        <div className="flex flex-col gap-4">
          {erroTroca && (
            <Alert variante="erro" className="p-3">
              <AlertDescription>{erroTroca}</AlertDescription>
            </Alert>
          )}
          <MercadoPagoCardForm
            idPrefix="trocar-cartao-renovacao"
            amount={Number(assinaturaAtual?.valor) || 1}
            cardholderEmail={emailPagador || barbearia.email || ""}
            loading={processando}
            submitLabel="Trocar cartão"
            onToken={(token, paymentMethodId) => lidarComTrocarCartaoRenovacao(token, paymentMethodId)}
            onCancel={() => setModalTrocarCartaoAberto(false)}
          />
        </div>
      </Modal>

      {/* MODAL: Reativar a renovação (sem cobrança agora) */}
      <Modal
        aberto={modalReativarAberto}
        aoFechar={() => {
          setModalReativarAberto(false);
          setErroReativacao(null);
        }}
        titulo="Reativar renovação"
        descricao={assinaturaAtual?.data_fim
          ? `Nada será cobrado agora. A renovação começa em ${formatarData(assinaturaAtual.data_fim)}.`
          : "Nada será cobrado agora."}
        tamanho="md"
      >
        <div className="flex flex-col gap-4">
          {erroReativacao && (
            <Alert variante="erro" className="p-3">
              <AlertDescription>{erroReativacao}</AlertDescription>
            </Alert>
          )}
          <MercadoPagoCardForm
            idPrefix="reativar-renovacao"
            amount={Number(assinaturaAtual?.valor) || 1}
            cardholderEmail={emailPagador || barbearia.email || ""}
            loading={processando}
            submitLabel="Reativar renovação"
            onToken={(token, paymentMethodId) => lidarComReativarRenovacao(token, paymentMethodId)}
            onCancel={() => setModalReativarAberto(false)}
          />
        </div>
      </Modal>

      {/* MODAL: Desistir da contratação (devolução integral) */}
      <Modal
        aberto={modalDesistirAberto}
        aoFechar={() => setModalDesistirAberto(false)}
        titulo="Desistir da contratação?"
        descricao="Você tem 7 dias a partir da contratação para desistir."
        tamanho="md"
      >
        <div className="flex flex-col gap-4 text-xs">
          <div className="p-3.5 rounded-xl bg-neutral-100 dark:bg-neutral-800/60 border border-neutral-200 dark:border-neutral-700 flex flex-col gap-2">
            <span>O valor pago será devolvido integralmente e a renovação será cancelada.</span>
            <span>O acesso é encerrado agora, e a devolução segue o prazo do seu meio de pagamento.</span>
          </div>
          <div className="flex items-center justify-end gap-2 pt-3 border-t border-neutral-200 dark:border-neutral-800">
            <Button type="button" variante="fantasma" onClick={() => setModalDesistirAberto(false)} disabled={processando}>
              Manter Assinatura
            </Button>
            <Button
              type="button"
              variante="cancelar-destrutivo"
              carregando={processando}
              disabled={processando}
              onClick={lidarComDesistirAssinatura}
            >
              Desistir e devolver
            </Button>
          </div>
        </div>
      </Modal>

      {/* MODAL 3: Confirmação de Cancelamento */}
      <Modal
        aberto={modalCancelarAberto}
        aoFechar={() => setModalCancelarAberto(false)}
        titulo="Cancelar Renovação Automática?"
        descricao="Entenda o que acontece após o cancelamento"
        tamanho="md"
      >
        <div className="flex flex-col gap-4 text-xs">
          {dentroPrazoDesistencia ? (
            <div className="p-3.5 rounded-xl bg-[#16A34A]/10 border border-[#16A34A]/20 text-[#16A34A] flex flex-col gap-1">
              <strong className="font-bold">Dentro dos 7 dias da contratação</strong>
              <span>Se você desistir agora, recebe de volta o valor pago e o acesso é encerrado na hora.</span>
              <span>Para só cancelar a renovação, o acesso continua até o fim do período pago, sem devolução.</span>
            </div>
          ) : (
            <div className="p-3.5 rounded-xl bg-amber-500/10 border border-amber-500/20 text-amber-700 dark:text-amber-400 flex flex-col gap-1">
              <strong className="font-bold">Após os 7 dias da contratação</strong>
              <span>Não há devolução do valor já pago. Você continua com acesso até o fim do período pago.</span>
            </div>
          )}
          <div className="p-3.5 rounded-xl bg-amber-500/10 border border-amber-500/20 text-amber-700 dark:text-amber-400 flex items-start gap-2.5">
            <AlertCircle className="h-5 w-5 shrink-0 mt-0.5" />
            <div>
              <strong className="block font-bold">Acesso mantido até o final do período</strong>
              <span>
                Seu acesso ao sistema continuará 100% ativo até{" "}
                <strong>
                  {assinaturaAtual
                    ? formatarData(assinaturaAtual.data_fim)
                    : "o fim do período"}
                </strong>
                . Você pode continuar agendando e atendendo normalmente até essa data.
              </span>
            </div>
          </div>

          <div className="p-3.5 rounded-xl bg-neutral-100 dark:bg-neutral-800/60 border border-neutral-200 dark:border-neutral-700 flex flex-col gap-2">
            <strong className="font-semibold text-neutral-800 dark:text-neutral-200">
              O que acontece após a data de término?
            </strong>
            <ul className="list-disc list-inside space-y-1 opacity-80">
              <li>Sua barbearia será ocultada da busca pública no app de clientes.</li>
              <li>A criação de novos agendamentos manuais será bloqueada.</li>
              <li>Sua conta e histórico de clientes continuarão salvos para reativação a qualquer momento.</li>
            </ul>
          </div>

          <div className="flex items-center justify-end gap-2 pt-3 border-t border-neutral-200 dark:border-neutral-800">
            <Button
              type="button"
              variante="fantasma"
              onClick={() => setModalCancelarAberto(false)}
              disabled={processando}
            >
              Manter Assinatura
            </Button>
            <Button
              type="button"
              variante="cancelar-destrutivo"
              carregando={processando}
              disabled={processando}
              onClick={lidarComCancelarAssinatura}
            >
              Confirmar Cancelamento
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}

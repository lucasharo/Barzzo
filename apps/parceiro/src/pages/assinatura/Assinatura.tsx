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
import { MercadoPagoCartaoSalvoForm } from "../../components/MercadoPagoCartaoSalvoForm";
import { criarClienteSupabaseBrowser } from "@barzzo/supabase";
import { obterMembroAtual } from "../../lib/unidade-atual";
import { chamarApi } from "../../lib/api";
import type { Barbearia, Plano, Assinatura, CicloAssinatura } from "@barzzo/tipos";
import { verificarAcessoPlano } from "@barzzo/dominio";
import {
  traduzirErro,
  formatarData,
} from "@barzzo/utilitarios";
import {
  CreditCard,
  Check,
  ArrowLeft,
  ShieldCheck,
  Clock,
  Sparkles,
  ArrowRight,
  AlertCircle,
  Users,
  Store,
  RefreshCw,
  Plus,
  Trash2,
  Lock,
  ArrowUpRight,
  Ban,
  MoreHorizontal,
} from "lucide-react";

type CartaoSalvo = {
  id: string;
  ultimos_digitos: string;
  bandeira: string;
  validade_mes: number | null;
  validade_ano: number | null;
  principal: boolean;
};

export default function PaginaAssinaturaParceiro() {
  const [carregando, setCarregando] = React.useState(true);
  const [barbearia, setBarbearia] = React.useState<Barbearia | null>(null);
  const [emailUsuarioAtual, setEmailUsuarioAtual] = React.useState("");
  const [planos, setPlanos] = React.useState<Plano[]>([]);
  const [assinaturaAtual, setAssinaturaAtual] = React.useState<Assinatura | null>(null);
  const [ciclo, setCiclo] = React.useState<CicloAssinatura>("semestral");
  const [processando, setProcessando] = React.useState(false);
  const [sucesso, setSucesso] = React.useState<string | null>(null);
  const [erro, setErro] = React.useState<string | null>(null);
  const [erroPagamento, setErroPagamento] = React.useState<string | null>(null);
  const [cartoesSalvos, setCartoesSalvos] = React.useState<CartaoSalvo[]>([]);
  const [erroCartoes, setErroCartoes] = React.useState<string | null>(null);
  const [carregandoCartoes, setCarregandoCartoes] = React.useState(false);
  const [cartaoNoMenu, setCartaoNoMenu] = React.useState<CartaoSalvo | null>(null);
  const [confirmandoExclusao, setConfirmandoExclusao] = React.useState(false);
  const [acaoCartaoEmAndamento, setAcaoCartaoEmAndamento] = React.useState(false);

  // Modais
  const [planoAlvo, setPlanoAlvo] = React.useState<Plano | null>(null);
  const [modalUpgradeAberto, setModalUpgradeAberto] = React.useState(false);
  const [modalCancelarAberto, setModalCancelarAberto] = React.useState(false);
  const [modalTrocarCartaoAberto, setModalTrocarCartaoAberto] = React.useState(false);
  const [usandoNovoCartaoNoUpgrade, setUsandoNovoCartaoNoUpgrade] = React.useState(false);
  const [selecionandoCartaoParaUpgrade, setSelecionandoCartaoParaUpgrade] = React.useState(false);
  const [cartaoParaAssinatura, setCartaoParaAssinatura] = React.useState<CartaoSalvo | null>(null);
  const [emailParaAssinatura, setEmailParaAssinatura] = React.useState("");

  // Campos de Cartão
  const cartaoPrincipal = cartoesSalvos.find((cartao) => cartao.principal) || null;
  const outrosCartoesSalvos = cartoesSalvos.filter((cartao) => cartao.id !== cartaoPrincipal?.id);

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
      setEmailUsuarioAtual(session.user.email || "");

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

      if (assDb) {
        setAssinaturaAtual(assDb as Assinatura);
      } else {
        setAssinaturaAtual(null);
      }
    } catch {
      setErro("Falha ao carregar planos e assinatura.");
    } finally {
      setCarregando(false);
    }
  }, []);

  React.useEffect(() => {
    carregarDados();
  }, [carregarDados]);

  const carregarCartoes = React.useCallback(async () => {
    if (!barbearia?.id) return;
    try {
      setCarregandoCartoes(true);
      setErroCartoes(null);
      const response = await chamarApi(`/api/listar-cartoes?barbearia_id=${encodeURIComponent(barbearia.id)}`);
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Não foi possível carregar os cartões.");
      setCartoesSalvos(Array.isArray(data.cartoes) ? data.cartoes : []);
      if (data.cartao_legado_invalido) {
        setErroCartoes("O cartão cadastrado anteriormente não está salvo no Mercado Pago. Cadastre um cartão válido para ativar as renovações.");
      }
    } catch (err: any) {
      setErroCartoes(traduzirErro(err, "Não foi possível carregar os cartões salvos."));
    } finally {
      setCarregandoCartoes(false);
    }
  }, [barbearia?.id]);

  React.useEffect(() => {
    if (barbearia?.id) void carregarCartoes();
  }, [barbearia?.id, carregarCartoes]);

  const limparFormularioCartao = () => {
    setUsandoNovoCartaoNoUpgrade(false);
    setSelecionandoCartaoParaUpgrade(false);
    setCartaoParaAssinatura(null);
    setEmailParaAssinatura("");
  };

  // 1. Ação para Assinar ou Fazer Upgrade com Cartão
  async function lidarComConfirmarAssinaturaOuUpgrade(cardToken: string, payerEmail: string, cardId: string) {
    if (!barbearia || !planoAlvo) return;

    try {
      setProcessando(true);
      setErro(null);
      setErroPagamento(null);
      setSucesso(null);

      const resp = await chamarApi("/api/assinar-com-cartao", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          barbearia_id: barbearia.id,
          plano_identificador: planoAlvo.identificador,
          ciclo,
          card_token: cardToken,
          card_id: cardId,
          payer_email: payerEmail,
        }),
      });

      const data = await resp.json();
      if (!resp.ok) {
        throw new Error(data.error || "Erro ao processar a assinatura.");
      }

      setSucesso(data.mensagem || "Plano ativado com sucesso! A renovação automática está ativa.");
      setModalUpgradeAberto(false);
      limparFormularioCartao();
      await carregarDados();
      await carregarCartoes();
    } catch (err: any) {
      setErroPagamento(traduzirErro(err, "Não foi possível concluir a assinatura. Confira os dados do cartão e tente novamente."));
    } finally {
      setProcessando(false);
    }
  }

  async function lidarComNovoCartaoParaAssinatura(cardToken: string, paymentMethodId: string, payerEmail: string) {
    if (!barbearia) return;
    try {
      setProcessando(true);
      setErroPagamento(null);
      const response = await chamarApi("/api/salvar-cartao", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          barbearia_id: barbearia.id,
          card_token: cardToken,
          email: payerEmail || barbearia.email,
          brand: paymentMethodId,
        }),
      });
      const data = await response.json();
      if (!response.ok || !data.sucesso || !data.card_id) {
        throw new Error(data.error || "Não foi possível salvar o cartão.");
      }

      const card: CartaoSalvo = {
        id: String(data.card_id),
        ultimos_digitos: String(data.last_four || ""),
        bandeira: String(data.brand || paymentMethodId || "Cartão"),
        validade_mes: null,
        validade_ano: null,
        principal: Boolean(data.principal),
      };
      setCartoesSalvos((atuais) => [...atuais.filter((item) => item.id !== card.id), card]);
      setCartaoParaAssinatura(card);
      setEmailParaAssinatura(payerEmail || emailUsuarioAtual);
      setUsandoNovoCartaoNoUpgrade(false);
      setSucesso("Cartão salvo. Informe o código de segurança para validar a cobrança.");
    } catch (err: any) {
      setErroPagamento(traduzirErro(err, "Não foi possível salvar o cartão. Confira os dados e tente novamente."));
    } finally {
      setProcessando(false);
    }
  }

  // 2. Ação para Salvar/Trocar Cartão de Renovação
  async function lidarComTrocarCartao(cardToken: string, paymentMethodId: string, payerEmail: string) {
    if (!barbearia) return;

    try {
      setProcessando(true);
      setErro(null);
      setErroPagamento(null);
      setSucesso(null);

      const respSalvar = await chamarApi("/api/salvar-cartao", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          barbearia_id: barbearia.id,
          card_token: cardToken,
          email: payerEmail || barbearia.email,
          brand: paymentMethodId,
        }),
      });

      if (!respSalvar.ok) {
        const errSalvar = await respSalvar.json();
        throw new Error(errSalvar.error || "Erro ao salvar cartão.");
      }

      setSucesso("Cartão de renovação cadastrado com sucesso!");
      setModalTrocarCartaoAberto(false);
      limparFormularioCartao();
      await carregarDados();
      await carregarCartoes();
    } catch (err: any) {
      setErroPagamento(traduzirErro(err, "Não foi possível salvar o cartão. Confira os dados e tente novamente."));
    } finally {
      setProcessando(false);
    }
  }

  async function lidarComDefinirCartaoPrincipal(cartao: CartaoSalvo) {
    if (!barbearia) return;
    try {
      setAcaoCartaoEmAndamento(true);
      const response = await chamarApi("/api/tornar-cartao-principal", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ barbearia_id: barbearia.id, card_id: cartao.id }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Não foi possível definir o cartão principal.");
      setSucesso(`Cartão final ${cartao.ultimos_digitos} definido para as cobranças da assinatura.`);
      setCartaoNoMenu(null);
      await carregarDados();
      await carregarCartoes();
    } catch (err: any) {
      setErroCartoes(traduzirErro(err, "Não foi possível definir o cartão principal."));
    } finally {
      setAcaoCartaoEmAndamento(false);
    }
  }

  async function selecionarCartaoParaUpgrade(cartao: CartaoSalvo) {
    setErroPagamento(null);
    setCartaoParaAssinatura(cartao);
    setEmailParaAssinatura(emailUsuarioAtual);
    setSelecionandoCartaoParaUpgrade(false);
  }

  async function lidarComExcluirCartao(cartao: CartaoSalvo) {
    if (!barbearia) return;
    try {
      setErroCartoes(null);
      setAcaoCartaoEmAndamento(true);
      const response = await chamarApi("/api/remover-cartao", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ barbearia_id: barbearia.id, card_id: cartao.id }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Não foi possível excluir o cartão.");
      setSucesso(data.aviso || `Cartão final ${cartao.ultimos_digitos} excluído.`);
      setCartaoNoMenu(null);
      setConfirmandoExclusao(false);
      await carregarDados();
      await carregarCartoes();
    } catch (err: any) {
      setErroCartoes(traduzirErro(err, "Não foi possível excluir o cartão."));
    } finally {
      setAcaoCartaoEmAndamento(false);
    }
  }

  // 3. Ação para Cancelar Renovação Automática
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
  const planoAtualId = assinaturaAtual?.plano_id || (emTrial ? planos.find((p) => p.identificador === "pro")?.id : null);
  const planoAtual = planos.find((p) => p.id === planoAtualId);
  const ordemAtual = planoAtual?.ordem ?? 0;

  const precoNovoPlano = planoAlvo
    ? ciclo === "semestral"
      ? planoAlvo.preco_semestral
      : planoAlvo.preco_mensal
    : 0;

  let creditoRestante = 0;
  if (assinaturaAtual && ativa && planoAlvo && planoAlvo.id !== assinaturaAtual.plano_id) {
    const diasTotais = assinaturaAtual.ciclo === "semestral" ? 180 : 30;
    const valorDiario = Number(assinaturaAtual.valor) / diasTotais;
    creditoRestante = Math.min(
      Number(assinaturaAtual.valor),
      Math.max(0, Number((valorDiario * diasRestantes).toFixed(2)))
    );
  }
  const valorFinalACobrar = Math.max(0.01, Number((precoNovoPlano - creditoRestante).toFixed(2)));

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
                  {assinaturaAtual.planos?.nome || "Plano Ativo"} ({assinaturaAtual.ciclo === "semestral" ? "Semestral" : "Mensal"})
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

      {/* Cartões salvos para renovação automática */}
      <section className="flex flex-col gap-3" aria-labelledby="cartoes-assinatura-titulo">
        <div>
          <h2 id="cartoes-assinatura-titulo" className="text-sm font-bold">Cartões de renovação</h2>
          <p className="text-xs opacity-70 mt-1">As cobranças da assinatura serão feitas no cartão principal.</p>
        </div>

        {carregandoCartoes && cartoesSalvos.length === 0 ? (
          <div className="flex items-center gap-2 py-3 text-sm opacity-70">
            <LoadingSpinner tamanho="sm" /> Carregando cartões salvos...
          </div>
        ) : cartoesSalvos.length ? (
          <div className="flex flex-col gap-2">
            {cartoesSalvos.map((cartao) => (
              <Card key={cartao.id} camada="primaria" className="p-3 flex items-center gap-3 shadow-none bg-white dark:bg-[#141416]">
                <div className="h-9 w-9 shrink-0 rounded-xl bg-[#EEEEF0] dark:bg-[#1C1C1F] text-[#B45A2B] flex items-center justify-center">
                  <CreditCard className="h-4 w-4" aria-hidden="true" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <strong className="text-sm font-bold capitalize">{cartao.bandeira} Final {cartao.ultimos_digitos}</strong>
                    {cartao.principal && (
                      <span className="rounded-full bg-[#16A34A]/10 px-2 py-0.5 text-[9px] font-bold uppercase text-[#16A34A]">
                        {barbearia.recorrencia_ativa ? "Principal · Renovação ativa" : "Principal"}
                      </span>
                    )}
                  </div>
                  <p className="mt-0.5 text-xs opacity-70">
                    {cartao.validade_mes && cartao.validade_ano
                      ? `Validade ${String(cartao.validade_mes).padStart(2, "0")}/${String(cartao.validade_ano).slice(-2)}`
                      : cartao.principal && barbearia.recorrencia_ativa
                        ? "Cobrança automática ao final do ciclo."
                        : "Cartão salvo para a assinatura."}
                  </p>
                </div>
                <Button
                  variante="fantasma"
                  tamanho="icone"
                  onClick={() => {
                    setCartaoNoMenu(cartao);
                    setConfirmandoExclusao(false);
                  }}
                  aria-label={`Opções do cartão ${cartao.bandeira} final ${cartao.ultimos_digitos}`}
                  title="Opções do cartão"
                  className="shrink-0"
                >
                  <MoreHorizontal className="h-5 w-5" aria-hidden="true" />
                </Button>
              </Card>
            ))}
          </div>
        ) : (
          <Card camada="primaria" className="p-4 shadow-none">
            <strong className="text-sm font-bold">Nenhum cartão cadastrado</strong>
            <p className="text-xs opacity-70 mt-1">Cadastre um cartão para ativar as renovações automáticas.</p>
          </Card>
        )}

        {erroCartoes && (
          <Alert variante="erro" className="p-3">
            <AlertDescription>{erroCartoes}</AlertDescription>
          </Alert>
        )}

        <Button
          type="button"
          variante="fantasma"
          leftIcon={<Plus className="h-4 w-4" aria-hidden="true" />}
          onClick={() => {
            limparFormularioCartao();
            setErroPagamento(null);
            setModalTrocarCartaoAberto(true);
          }}
          className="w-full min-h-[52px] justify-start rounded-xl border border-dashed border-neutral-300 bg-white text-sm font-semibold dark:border-neutral-700 dark:bg-[#141416]"
        >
          Cadastrar novo cartão
        </Button>
      </section>

      {/* Alternador de Ciclo: Mensal vs Semestral */}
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
            Plano Mensal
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
            Plano Semestral
            <span className="text-[10px] px-1.5 py-0.5 rounded bg-white/20 uppercase font-black">
              Economize
            </span>
          </button>
        </div>
        <span className="text-xs opacity-60">
          {ciclo === "semestral"
            ? "Pagamento único a cada 6 meses com até 17% de economia"
            : "Cobrança mensal sem fidelidade"}
        </span>
      </div>

      {/* Grade de Planos */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
        {planos.map((plano) => {
          const ehPlanoAtual =
            (ativa && assinaturaAtual?.plano_id === plano.id) ||
            (emTrial && plano.identificador === "pro");
          const ehUpgrade = plano.ordem > ordemAtual;
          const ehDowngrade = plano.ordem < ordemAtual;
          const downgradeBloqueado = ehDowngrade && diasRestantes > 7 && !emTrial;

          const preco = ciclo === "semestral" ? plano.preco_semestral : plano.preco_mensal;
          const precoMesEquivalente =
            ciclo === "semestral" ? Number((plano.preco_semestral / 6).toFixed(2)) : plano.preco_mensal;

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

                  {ciclo === "semestral" && (
                    <span className="text-[11px] opacity-60">
                      Total: {formatarMoeda(preco)} por 6 meses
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
                        limparFormularioCartao();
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
                        limparFormularioCartao();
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
        descricao={`Ciclo ${ciclo === "semestral" ? "Semestral" : "Mensal"} com renovação automática`}
        tamanho="md"
      >
        {planoAlvo && (
          <div className="flex flex-col gap-5">
            {erroPagamento && (
              <Alert variante="erro" className="p-3">
                <AlertDescription>{erroPagamento}</AlertDescription>
              </Alert>
            )}

            {/* Demonstrativo da cobrança inicial e das próximas renovações */}
            <div className="p-4 rounded-xl bg-neutral-100 dark:bg-neutral-800/80 border border-neutral-200 dark:border-neutral-700 flex flex-col gap-2.5 text-xs">
              <div className="flex items-center justify-between">
                <span>Valor integral do ciclo ({ciclo}):</span>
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
                Depois, o Mercado Pago renova pelo valor integral a cada {ciclo === "semestral" ? "6 meses" : "mês"}.
              </span>
            </div>

            {/* Seleção de outro cartão salvo */}
            {selecionandoCartaoParaUpgrade ? (
              <div className="flex flex-col gap-3" aria-label="Selecionar cartão para assinatura">
                <p className="text-sm font-semibold">Escolha outro cartão salvo</p>
                {outrosCartoesSalvos.map((cartao) => (
                  <Button
                    key={cartao.id}
                    type="button"
                    variante="fantasma"
                    leftIcon={<CreditCard className="h-5 w-5 text-[#B45A2B]" aria-hidden="true" />}
                    disabled={processando}
                    onClick={() => void selecionarCartaoParaUpgrade(cartao)}
                    className="w-full min-h-[56px] justify-start rounded-xl border border-[#B45A2B]/30 px-4 text-left"
                  >
                    {cartao.bandeira} final {cartao.ultimos_digitos}
                  </Button>
                ))}
                <Button
                  type="button"
                  variante="principal"
                  leftIcon={<Plus className="h-4 w-4" aria-hidden="true" />}
                  onClick={() => {
                    limparFormularioCartao();
                    setUsandoNovoCartaoNoUpgrade(true);
                  }}
                  className="w-full"
                >
                  Cadastrar novo cartão
                </Button>
                <Button
                  type="button"
                  variante="fantasma"
                  leftIcon={<ArrowLeft className="h-4 w-4" aria-hidden="true" />}
                  onClick={() => setSelecionandoCartaoParaUpgrade(false)}
                  className="w-full"
                >
                  Voltar ao cartão atual
                </Button>
              </div>
            ) : cartaoParaAssinatura && !usandoNovoCartaoNoUpgrade ? (
              <div className="flex flex-col gap-4">
                <div className="flex items-center justify-between rounded-xl border border-[#B45A2B]/30 p-3">
                  <div className="flex items-center gap-2.5">
                    <CreditCard className="h-5 w-5 text-[#B45A2B]" aria-hidden="true" />
                    <strong className="text-sm capitalize">{cartaoParaAssinatura.bandeira} final {cartaoParaAssinatura.ultimos_digitos}</strong>
                  </div>
                  <Button
                    type="button"
                    variante="fantasma"
                    tamanho="sm"
                    leftIcon={<ArrowLeft className="h-4 w-4" aria-hidden="true" />}
                    disabled={processando}
                    onClick={() => {
                      setCartaoParaAssinatura(null);
                      setEmailParaAssinatura("");
                      setErroPagamento(null);
                    }}
                  >
                    Trocar cartão
                  </Button>
                </div>
                <MercadoPagoCartaoSalvoForm
                  idPrefix="assinatura-cartao-salvo"
                  cardId={cartaoParaAssinatura.id}
                  initialEmail={emailParaAssinatura || emailUsuarioAtual || barbearia.email || ""}
                  loading={processando}
                  submitLabel={`Confirmar e pagar ${formatarMoeda(valorFinalACobrar)}`}
                  onToken={(token, payerEmail) => lidarComConfirmarAssinaturaOuUpgrade(token, payerEmail, cartaoParaAssinatura.id)}
                  onCancel={() => setModalUpgradeAberto(false)}
                />
              </div>
            ) : cartaoPrincipal && !usandoNovoCartaoNoUpgrade ? (
              /* Cartão principal escolhido */
              <div className="flex flex-col gap-3">
                <div className="p-3.5 rounded-xl border border-[#B45A2B]/40 bg-[#B45A2B]/5 flex items-center justify-between">
                  <div className="flex items-center gap-2.5">
                    <CreditCard className="h-5 w-5 text-[#B45A2B]" />
                    <div className="text-xs">
                      <strong className="block font-bold capitalize">
                        {barbearia.mercado_pago_card_brand || "Cartão"} final {barbearia.mercado_pago_card_last_four}
                      </strong>
                      <span className="opacity-70">Cartão seguro cadastrado</span>
                    </div>
                  </div>
                  <Button
                    type="button"
                    variante="fantasma"
                    tamanho="sm"
                    leftIcon={<CreditCard className="h-4 w-4" aria-hidden="true" />}
                    onClick={() => {
                      setErroPagamento(null);
                      if (outrosCartoesSalvos.length) {
                        setSelecionandoCartaoParaUpgrade(true);
                      } else {
                        setUsandoNovoCartaoNoUpgrade(true);
                      }
                    }}
                    className="text-xs text-[#B45A2B] font-bold"
                  >
                    Usar outro cartão
                  </Button>
                </div>

                <div className="flex items-center justify-end gap-2 pt-2 border-t border-neutral-200 dark:border-neutral-800">
                  <Button
                    type="button"
                    variante="fantasma"
                    leftIcon={<Ban className="h-4 w-4" aria-hidden="true" />}
                    onClick={() => setModalUpgradeAberto(false)}
                    disabled={processando}
                  >
                    Cancelar
                  </Button>
                  <Button
                    type="button"
                    variante="principal"
                    leftIcon={<Lock className="h-4 w-4" aria-hidden="true" />}
                    carregando={processando}
                    disabled={processando}
                    onClick={() => {
                      setErroPagamento(null);
                      setCartaoParaAssinatura(cartaoPrincipal);
                      setEmailParaAssinatura(emailUsuarioAtual);
                    }}
                  >
                    Confirmar e Pagar {formatarMoeda(valorFinalACobrar)}
                  </Button>
                </div>
              </div>
            ) : (
              /* Formulário de Novo Cartão */
              <div className="flex flex-col gap-4">
                {cartaoPrincipal && (
                  <Button
                    type="button"
                    variante="fantasma"
                    tamanho="sm"
                    leftIcon={<ArrowLeft className="h-4 w-4" aria-hidden="true" />}
                    onClick={() => {
                      setUsandoNovoCartaoNoUpgrade(false);
                      setSelecionandoCartaoParaUpgrade(outrosCartoesSalvos.length > 0);
                      setErroPagamento(null);
                    }}
                    className="w-full justify-start text-xs text-[#B45A2B] font-bold"
                  >
                    Voltar para os cartões
                  </Button>
                )}
                {erroPagamento && <Alert variante="erro" className="p-3"><AlertDescription>{erroPagamento}</AlertDescription></Alert>}
                <MercadoPagoCardForm
                  idPrefix="assinatura-card"
                  amount={valorFinalACobrar}
                  loading={processando}
                  submitLabel={`Assinar e ativar ${formatarMoeda(valorFinalACobrar)}`}
                  onToken={(token, paymentMethodId, payerEmail) => lidarComNovoCartaoParaAssinatura(token, paymentMethodId, payerEmail)}
                  onCancel={() => setModalUpgradeAberto(false)}
                />
              </div>
            )}
          </div>
        )}
      </Modal>

      {/* Bottom sheet de ações do cartão */}
      <Modal
        aberto={Boolean(cartaoNoMenu)}
        aoFechar={() => {
          setCartaoNoMenu(null);
          setConfirmandoExclusao(false);
        }}
        titulo={confirmandoExclusao ? "Excluir cartão?" : "Opções do cartão"}
        descricao={cartaoNoMenu ? `${cartaoNoMenu.bandeira} final ${cartaoNoMenu.ultimos_digitos}` : undefined}
        tamanho="sm"
        posicao="responsivo"
      >
        {cartaoNoMenu && (confirmandoExclusao ? (
          <div className="flex flex-col gap-3">
            {erroCartoes && <Alert variante="erro" role="alert"><AlertDescription>{erroCartoes}</AlertDescription></Alert>}
            <p className="text-sm opacity-80">Este cartão será removido dos cartões salvos da assinatura.</p>
            <Button
              type="button"
              variante="cancelar-destrutivo"
              leftIcon={<Trash2 className="h-4 w-4" aria-hidden="true" />}
              carregando={acaoCartaoEmAndamento}
              onClick={() => void lidarComExcluirCartao(cartaoNoMenu)}
              className="w-full"
            >
              Excluir cartão
            </Button>
            <Button
              type="button"
              variante="fantasma"
              leftIcon={<ArrowRight className="h-4 w-4 rotate-180" aria-hidden="true" />}
              disabled={acaoCartaoEmAndamento}
              onClick={() => setConfirmandoExclusao(false)}
              className="w-full"
            >
              Voltar
            </Button>
          </div>
        ) : (
          <div className="flex flex-col gap-2">
            {!cartaoNoMenu.principal && (
              <Button
                type="button"
                variante="fantasma"
                leftIcon={<Check className="h-4 w-4" aria-hidden="true" />}
                carregando={acaoCartaoEmAndamento}
                onClick={() => void lidarComDefinirCartaoPrincipal(cartaoNoMenu)}
                className="w-full justify-start"
              >
                Tornar principal
              </Button>
            )}
            <Button
              type="button"
              variante="fantasma"
              leftIcon={<Trash2 className="h-4 w-4" aria-hidden="true" />}
              disabled={acaoCartaoEmAndamento}
              onClick={() => {
                setErroCartoes(null);
                setConfirmandoExclusao(true);
              }}
              className="w-full justify-start text-[#DC2626] hover:bg-red-50 dark:hover:bg-red-950/20"
            >
              Excluir
            </Button>
          </div>
        ))}
      </Modal>

      {/* MODAL 2: Cadastrar cartão de renovação */}
      <Modal
        aberto={modalTrocarCartaoAberto}
        aoFechar={() => {
          setModalTrocarCartaoAberto(false);
          setErroPagamento(null);
        }}
        titulo="Cadastrar novo cartão"
        descricao="O cartão cadastrado será utilizado para as futuras renovações automáticas"
        tamanho="md"
        posicao="responsivo"
      >
        {erroPagamento && <Alert variante="erro" className="mb-4 p-3"><AlertDescription>{erroPagamento}</AlertDescription></Alert>}
        <MercadoPagoCardForm
          idPrefix="salvar-card"
          amount={0.01}
          loading={processando}
          submitLabel="Salvar cartão"
          onToken={(token, paymentMethodId, payerEmail) => lidarComTrocarCartao(token, paymentMethodId, payerEmail)}
          onCancel={() => setModalTrocarCartaoAberto(false)}
        />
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

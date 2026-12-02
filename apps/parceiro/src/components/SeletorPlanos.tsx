import * as React from "react";
import { Button, Card, CardContent, CardDescription, CardHeader, CardTitle, LoadingSpinner, Alert, AlertDescription } from "@barzzo/ui";
import { criarClienteSupabaseBrowser } from "@barzzo/supabase";
import { calcularPrecoMensalEquivalente, MESES_POR_CICLO } from "@barzzo/dominio";
import type { Plano, CicloAssinatura } from "@barzzo/tipos";
import { Check, Users } from "lucide-react";

interface Props {
  /** "inicio": vitrine da tela inicial. "escolha": passo 1 do cadastro (com plano selecionado). */
  modo: "inicio" | "escolha";
  /** Identificador do plano selecionado (modo escolha). */
  selecionado?: string | null;
  aoEscolher: (plano: Plano) => void;
}

const formatarMoeda = (valor: number) =>
  new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(valor || 0);

const NOTA_CICLO: Record<CicloAssinatura, string> = {
  mensal: "Cobrança mensal, sem fidelidade (após o teste)",
  semestral: "6 meses: você paga 5 e ganha 1 mês (17% de economia)",
  anual: "12 meses: você paga 10 e ganha 2 meses (17% de economia)",
};

const nomeCurto = (nome: string) => nome.replace(/^Plano\s+/i, "");

const precoDoCiclo = (plano: Plano, ciclo: CicloAssinatura) =>
  ciclo === "anual" ? plano.preco_anual : ciclo === "semestral" ? plano.preco_semestral : plano.preco_mensal;

export function SeletorPlanos({ modo, selecionado: identificadorSelecionado, aoEscolher }: Props) {
  const [planos, setPlanos] = React.useState<Plano[]>([]);
  const [carregando, setCarregando] = React.useState(true);
  const [erro, setErro] = React.useState(false);
  const [ciclo, setCiclo] = React.useState<CicloAssinatura>("mensal");

  React.useEffect(() => {
    let ativo = true;
    (criarClienteSupabaseBrowser().from("planos") as any)
      .select("*")
      .eq("ativo", true)
      .order("ordem", { ascending: true })
      .then(({ data, error }: { data: Plano[] | null; error: unknown }) => {
        if (!ativo) return;
        if (error || !data?.length) setErro(true);
        else setPlanos(data);
        setCarregando(false);
      });
    return () => {
      ativo = false;
    };
  }, []);

  if (carregando) {
    return (
      <div className="py-12 flex justify-center">
        <LoadingSpinner tamanho="lg" className="text-[#B45A2B]" />
      </div>
    );
  }

  if (erro) {
    return (
      <Alert variante="erro">
        <AlertDescription>Não foi possível carregar os planos agora. Tente novamente em instantes.</AlertDescription>
      </Alert>
    );
  }

  const botaoCiclo = (valor: CicloAssinatura, rotulo: string, selo?: string) => (
    <button
      key={valor}
      type="button"
      onClick={() => setCiclo(valor)}
      className={`px-4 sm:px-5 py-2 rounded-lg text-xs font-bold transition-all min-h-[44px] flex items-center gap-1.5 ${
        ciclo === valor ? "bg-[#B45A2B] text-white shadow-sm" : "opacity-60 hover:opacity-100"
      }`}
    >
      {rotulo}
      {selo && <span className="text-[10px] px-1.5 py-0.5 rounded bg-white/20 uppercase font-black">{selo}</span>}
    </button>
  );

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col items-center gap-3">
        <div className="p-1 rounded-xl bg-neutral-200 dark:bg-neutral-800 flex flex-wrap items-center justify-center gap-1">
          {botaoCiclo("mensal", "Mensal")}
          {botaoCiclo("semestral", "Semestral", "1 mês grátis")}
          {botaoCiclo("anual", "Anual", "2 meses grátis")}
        </div>
        <span className="text-xs opacity-60 text-center">{NOTA_CICLO[ciclo]}</span>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
        {planos.map((plano) => {
          const total = precoDoCiclo(plano, ciclo);
          const selecionado = modo === "escolha" && plano.identificador === identificadorSelecionado;
          const destaque = modo === "inicio" && plano.identificador === "pro";
          return (
            <Card
              key={plano.id}
              className={`border relative flex flex-col justify-between transition-all ${
                selecionado
                  ? "border-[#B45A2B] ring-2 ring-[#B45A2B] shadow-md"
                  : destaque
                  ? "border-[#B45A2B] ring-1 ring-[#B45A2B]"
                  : "border-neutral-200/80 dark:border-neutral-800"
              }`}
            >
              {selecionado && (
                <div className="absolute -top-3 left-1/2 -translate-x-1/2 px-3 py-0.5 rounded-full bg-[#B45A2B] text-white text-[10px] font-black uppercase tracking-wider shadow">
                  Selecionado
                </div>
              )}
              <CardHeader className="pb-4">
                <CardTitle className="text-lg font-bold">{plano.nome}</CardTitle>
                <CardDescription className="text-xs min-h-[36px]">{plano.descricao}</CardDescription>
                <div className="mt-4 flex flex-col gap-1">
                  <div className="flex items-baseline gap-1">
                    <span className="text-3xl font-extrabold text-[#B45A2B]">
                      {formatarMoeda(calcularPrecoMensalEquivalente(total, ciclo))}
                    </span>
                    <span className="text-xs opacity-60">/mês</span>
                  </div>
                  {ciclo !== "mensal" && (
                    <span className="text-[11px] opacity-60">
                      Total: {formatarMoeda(total)} por {MESES_POR_CICLO[ciclo]} meses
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
                        ? "Profissionais ilimitados"
                        : `Até ${plano.limite_profissionais} profissional(is)`}
                    </span>
                  </div>
                  {plano.recursos?.map((recurso, i) => (
                    <div key={i} className="flex items-center gap-2 text-xs opacity-80">
                      <Check className="h-4 w-4 text-[#16A34A] shrink-0" />
                      <span>{recurso}</span>
                    </div>
                  ))}
                </div>
                <Button
                  variante={selecionado || destaque ? "principal" : "secundario"}
                  onClick={() => aoEscolher(plano)}
                  className="w-full font-bold text-xs min-h-[44px]"
                >
                  {modo === "escolha"
                    ? selecionado
                      ? `Continuar com ${nomeCurto(plano.nome)}`
                      : `Escolher ${nomeCurto(plano.nome)}`
                    : "Testar 30 dias grátis"}
                </Button>
              </CardContent>
            </Card>
          );
        })}
      </div>
    </div>
  );
}

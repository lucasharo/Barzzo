"use client";

import * as React from "react";
import { Check } from "lucide-react";
import { LinkApp } from "../link-app";

type Ciclo = "mensal" | "semestral" | "anual";

interface Preco {
  /** Valor equivalente por mês no ciclo. */
  porMes: string;
  /** Total cobrado no ciclo. */
  total: string;
}

interface Plano {
  nome: string;
  descricao: string;
  precos: Record<Ciclo, Preco>;
  recursos: string[];
  destaque?: boolean;
}

// Semestral = 5 mensalidades por 6 meses (Solo 249, Pro 499, Growth 949, Rede 1.749).
// Anual = 10 mensalidades por 12 meses (Solo 499, Pro 999, Growth 1.899, Rede 3.499).
const PLANOS: Plano[] = [
  {
    nome: "Solo",
    descricao: "Para quem atende sozinho.",
    precos: {
      mensal: { porMes: "49,90", total: "49,90" },
      semestral: { porMes: "41,50", total: "249,00" },
      anual: { porMes: "41,58", total: "499,00" },
    },
    recursos: ["1 profissional", "Agendamentos ilimitados", "Todas as funcionalidades", "Marketplace Barzzo", "1 unidade"],
  },
  {
    nome: "Pro",
    descricao: "Para barbearias com equipe pequena.",
    precos: {
      mensal: { porMes: "99,90", total: "99,90" },
      semestral: { porMes: "83,17", total: "499,00" },
      anual: { porMes: "83,25", total: "999,00" },
    },
    recursos: ["Até 5 profissionais", "Agendamentos ilimitados", "Todas as funcionalidades", "Marketplace Barzzo", "1 unidade"],
  },
  {
    nome: "Growth",
    descricao: "Para quem quer abrir a segunda unidade.",
    destaque: true,
    precos: {
      mensal: { porMes: "189,90", total: "189,90" },
      semestral: { porMes: "158,17", total: "949,00" },
      anual: { porMes: "158,25", total: "1.899,00" },
    },
    recursos: ["Até 15 profissionais", "Agendamentos ilimitados", "Todas as funcionalidades", "Matriz + 1 filial", "Suporte prioritário"],
  },
  {
    nome: "Rede",
    descricao: "Para redes com várias unidades.",
    precos: {
      mensal: { porMes: "349,90", total: "349,90" },
      semestral: { porMes: "291,50", total: "1.749,00" },
      anual: { porMes: "291,58", total: "3.499,00" },
    },
    recursos: ["Profissionais ilimitados", "Agendamentos ilimitados", "Todas as funcionalidades", "Matriz e filiais ilimitadas", "Gerente de contas dedicado"],
  },
];

const ROTULOS: Record<Ciclo, string> = { mensal: "Mensal", semestral: "Semestral", anual: "Anual" };

const ECONOMIA: Record<Ciclo, string> = {
  mensal: "",
  semestral: "1 mês grátis no plano semestral",
  anual: "2 meses grátis no plano anual",
};

const SELO_CICLO: Record<Ciclo, string> = { mensal: "", semestral: "1 mês grátis", anual: "2 meses grátis" };

const NOTA_CICLO: Record<Ciclo, string> = {
  mensal: "Cobrança mensal, sem fidelidade (após o teste)",
  semestral: "6 meses: você paga 5 e ganha 1 mês (17% de economia)",
  anual: "12 meses: você paga 10 e ganha 2 meses (17% de economia)",
};

const COBRANCA: Record<Ciclo, (total: string) => string> = {
  mensal: () => "",
  semestral: (total) => `R$ ${total} a cada 6 meses`,
  anual: (total) => `R$ ${total} por ano`,
};

export function Planos() {
  const [ciclo, setCiclo] = React.useState<Ciclo>("mensal");

  return (
    <section id="planos" className="alt">
      <div className="wrap">
        <div className="cabeca-secao rev">
          <span className="eyebrow">Planos</span>
          <h2>
            Comece grátis e <span className="destaque">cresça no seu ritmo</span>
          </h2>
          <p>
            30 dias de teste sem cartão. Todos os recursos em todos os planos, a diferença está no tamanho
            da equipe e no número de unidades.
          </p>
          <div className="toggle-bloco">
            <div className="toggle" role="group" aria-label="Ciclo de cobrança">
              {(["mensal", "semestral", "anual"] as const).map((c) => (
                <button
                  key={c}
                  type="button"
                  className={ciclo === c ? "on" : ""}
                  aria-pressed={ciclo === c}
                  onClick={() => setCiclo(c)}
                >
                  {ROTULOS[c]}
                  {SELO_CICLO[c] && <em>{SELO_CICLO[c]}</em>}
                </button>
              ))}
            </div>
            <span className="toggle-nota">{NOTA_CICLO[ciclo]}</span>
          </div>
        </div>

        <div className="planos">
          {PLANOS.map((p) => {
            const preco = p.precos[ciclo];
            return (
              <div key={p.nome} className={`plano rev${p.destaque ? " top" : ""}`}>
                {p.destaque && <span className="selo">Mais completo para crescer</span>}
                <h3>{p.nome}</h3>
                <div className="desc">{p.descricao}</div>
                <div>
                  <div className="valor">
                    R$ {preco.porMes}
                    <small>/mês</small>
                  </div>
                  <div className="eco">{ECONOMIA[ciclo]}</div>
                  <div className="cobra">{COBRANCA[ciclo](preco.total)}</div>
                </div>
                <ul>
                  {p.recursos.map((r) => (
                    <li key={r}>
                      <Check aria-hidden="true" />
                      {r}
                    </li>
                  ))}
                </ul>
                <LinkApp
                  app="parceiro"
                  target="_blank"
                  rel="noopener noreferrer"
                  className={`btn ${p.destaque ? "btn-principal" : "btn-contorno"}`}
                >
                  Testar 30 dias grátis
                </LinkApp>
              </div>
            );
          })}
        </div>
        <p className="nota">
          Reembolso integral em até 7 dias após a contratação. Depois disso não há reembolso, mas o acesso
          continua até o fim do período pago.
        </p>
      </div>
    </section>
  );
}

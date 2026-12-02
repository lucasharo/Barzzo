// packages/dominio/src/assinaturas.ts
// Regras de negócio para planos SaaS, assinaturas, MRR e limites de equipe.

import type { CicloAssinatura, StatusAssinatura } from "@barzzo/tipos";

export const MESES_POR_CICLO: Record<CicloAssinatura, number> = {
  mensal: 1,
  semestral: 6,
  anual: 12,
};

/**
 * Mensalidades efetivamente pagas em cada ciclo: o semestral desconta 1 mês (6 - 1)
 * e o anual desconta 2 meses (12 - 2).
 */
export const MESES_PAGOS_POR_CICLO: Record<CicloAssinatura, number> = {
  mensal: 1,
  semestral: 5,
  anual: 10,
};

/** Valor "por mês" exibido: total do ciclo dividido pelos meses do ciclo (6 ou 12). */
export function calcularPrecoMensalEquivalente(totalCiclo: number, ciclo: CicloAssinatura): number {
  return Number((totalCiclo / MESES_POR_CICLO[ciclo]).toFixed(2));
}

/** Economia do ciclo (semestral ou anual) em relação a pagar todos os meses no mensal. */
export function calcularEconomiaCiclo(
  precoMensal: number,
  totalCiclo: number,
  ciclo: CicloAssinatura
): { economiaTotal: number; percentualEconomia: number } {
  if (precoMensal <= 0 || totalCiclo <= 0) return { economiaTotal: 0, percentualEconomia: 0 };
  const custoMensal = precoMensal * MESES_POR_CICLO[ciclo];
  const economiaTotal = Math.max(0, Number((custoMensal - totalCiclo).toFixed(2)));
  return { economiaTotal, percentualEconomia: Math.round((economiaTotal / custoMensal) * 100) };
}

/**
 * Calcula a receita recorrente mensal (MRR) baseada nas assinaturas ativas.
 * Nos ciclos semestral e anual, o valor é rateado em 6 e 12 meses.
 */
export function calcularMRR(
  assinaturas: Array<{
    ciclo: CicloAssinatura;
    valor: number;
    status: StatusAssinatura;
  }>
): number {
  if (!assinaturas || assinaturas.length === 0) return 0;

  const total = assinaturas.reduce((acumulado, ass) => {
    if (ass.status !== "ativa" || ass.valor <= 0) return acumulado;
    return acumulado + ass.valor / MESES_POR_CICLO[ass.ciclo];
  }, 0);

  return Number(total.toFixed(2));
}

/**
 * Valida se uma barbearia tem permissão para operar com base no estado da assinatura e vigência de trial.
 */
export function verificarAcessoPlano(
  status: StatusAssinatura,
  trialFim?: string | null,
  agora: Date = new Date()
): { acessoPermitido: boolean; motivoBloqueio?: string } {
  if (status === "ativa") {
    return { acessoPermitido: true };
  }

  if (status === "trial") {
    if (!trialFim) {
      return { acessoPermitido: true };
    }
    const fimTime = new Date(trialFim).getTime();
    if (agora.getTime() <= fimTime) {
      return { acessoPermitido: true };
    }
    return {
      acessoPermitido: false,
      motivoBloqueio:
        "Seu período de testes de 30 dias expirou. Escolha um plano para continuar gerenciando sua barbearia sem interrupções.",
    };
  }

  if (status === "suspensa") {
    return {
      acessoPermitido: false,
      motivoBloqueio: "Esta barbearia encontra-se suspensa pela administração do Barzzo.",
    };
  }

  if (status === "vencida") {
    return {
      acessoPermitido: false,
      motivoBloqueio: "Sua assinatura está vencida. Regularize o pagamento para restaurar o acesso completo.",
    };
  }

  return {
    acessoPermitido: false,
    motivoBloqueio: "Assinatura inativa ou cancelada.",
  };
}

/**
 * Valida se o estabelecimento pode cadastrar mais um profissional sem exceder o teto do plano.
 */
export function validarCapacidadeEquipe(
  limiteProfissionais: number | null,
  totalProfissionaisAtuais: number
): { permitido: boolean; motivo?: string } {
  if (limiteProfissionais === null || limiteProfissionais === undefined) {
    return { permitido: true }; // Ilimitado (ex: Rede)
  }

  if (totalProfissionaisAtuais >= limiteProfissionais) {
    return {
      permitido: false,
      motivo: `Seu plano atual permite no máximo ${limiteProfissionais} profissional(is). Faça upgrade do seu plano para expandir sua equipe.`,
    };
  }

  return { permitido: true };
}

/**
 * Calcula a economia monetária e percentual oferecida pela assinatura semestral em relação à mensal.
 */
export function calcularEconomiaSemestral(
  precoMensal: number,
  precoSemestral: number
): { economiaTotal: number; percentualEconomia: number } {
  if (precoMensal <= 0 || precoSemestral <= 0) {
    return { economiaTotal: 0, percentualEconomia: 0 };
  }

  const custoSeisMesesMensal = precoMensal * 6;
  const economiaTotal = Math.max(0, Number((custoSeisMesesMensal - precoSemestral).toFixed(2)));
  const percentualEconomia = Math.round((economiaTotal / custoSeisMesesMensal) * 100);

  return {
    economiaTotal,
    percentualEconomia,
  };
}

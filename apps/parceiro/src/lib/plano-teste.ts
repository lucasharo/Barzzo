import type { IdentificadorPlano } from "@barzzo/tipos";

const CHAVE = "barzzo:plano-teste";
export const PLANO_TESTE_PADRAO: IdentificadorPlano = "pro";
const VALIDOS: IdentificadorPlano[] = ["solo", "pro", "growth", "rede"];

export function ehPlanoValido(valor: string | null | undefined): valor is IdentificadorPlano {
  return !!valor && (VALIDOS as string[]).includes(valor);
}

/** Plano escolhido para o teste: o da URL vale mais; senão o último escolhido nesta sessão. */
export function lerPlanoDoTeste(doParametro?: string | null): IdentificadorPlano | null {
  if (ehPlanoValido(doParametro)) return doParametro;
  try {
    const salvo = sessionStorage.getItem(CHAVE);
    return ehPlanoValido(salvo) ? salvo : null;
  } catch {
    return null;
  }
}

export function gravarPlanoDoTeste(plano: IdentificadorPlano) {
  try {
    sessionStorage.setItem(CHAVE, plano);
  } catch {
    // Sem armazenamento: o plano segue pela URL.
  }
}

export const rotaOnboarding = (plano: IdentificadorPlano) => `/onboarding?plano=${plano}`;

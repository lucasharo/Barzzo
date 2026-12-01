// Regras puras de troca de plano e crédito proporcional (Task 14).

export const MESES_POR_CICLO = { mensal: 1, semestral: 6, anual: 12 };
// Valor mínimo cobrado quando o crédito cobre quase todo o novo ciclo. A confirmar no sandbox.
export const COBRANCA_MINIMA = 1;

const DIA = 86400000;
const arredondar = (valor) => Math.round(valor * 100) / 100;

export function precoDoPlano(plano, ciclo) {
  const valor = Number(plano?.[`preco_${ciclo}`]);
  if (!MESES_POR_CICLO[ciclo] || !Number.isFinite(valor) || valor <= 0) {
    throw new Error('O preço do plano está inválido.');
  }
  return valor;
}

/** Crédito do período vigente: valor do período x dias restantes / dias totais. */
export function calcularCredito(assinatura, agora = new Date()) {
  if (!assinatura) return 0;
  const fim = new Date(assinatura.data_fim);
  const inicio = new Date(fim);
  inicio.setMonth(inicio.getMonth() - (MESES_POR_CICLO[assinatura.ciclo] || 1));
  const total = Math.round((fim - inicio) / DIA);
  const restantes = Math.min(total, Math.max(0, Math.ceil((fim - agora) / DIA)));
  const valor = Number(assinatura.valor) || 0;
  return total > 0 ? arredondar((valor * restantes) / total) : 0;
}

/**
 * Decide como tratar o pedido de assinatura.
 * - agendada: Solo ou Pro durante o teste, cobra ao fim do teste.
 * - imediata: nova assinatura ou Growth/Rede durante o teste.
 * - upgrade: troca imediata com crédito.
 * - recusada: já é a assinatura atual, ou a troca só vale após o período pago.
 */
export function classificarPedido({ plano, ciclo, assinaturaAtual, planoAtual, trialFim, planoPro, agora = new Date() }) {
  const valorRecorrente = precoDoPlano(plano, ciclo);
  const vigente = assinaturaAtual && new Date(assinaturaAtual.data_fim) > agora ? assinaturaAtual : null;

  if (vigente) {
    const ordemAtual = Number(planoAtual?.ordem ?? 0);
    const ordemNova = Number(plano.ordem);
    const mesesAtual = MESES_POR_CICLO[vigente.ciclo] || 1;
    const mesesNovo = MESES_POR_CICLO[ciclo];
    if (ordemNova === ordemAtual && mesesNovo === mesesAtual) {
      return { tipo: 'recusada', motivo: 'Este já é o seu plano atual.' };
    }
    if (ordemNova < ordemAtual || mesesNovo < mesesAtual) {
      return { tipo: 'recusada', motivo: 'Reduzir o plano ou o ciclo só vale após o fim do período já pago.' };
    }
    const credito = calcularCredito(vigente, agora);
    const cobranca = Math.max(COBRANCA_MINIMA, arredondar(valorRecorrente - credito));
    return { tipo: 'upgrade', valorRecorrente, credito, cobranca };
  }

  const emTeste = trialFim && new Date(trialFim) > agora;
  if (emTeste && Number(plano.ordem) <= Number(planoPro?.ordem ?? 2)) {
    return { tipo: 'agendada', valorRecorrente, credito: 0, cobranca: valorRecorrente, inicioCobranca: new Date(trialFim).toISOString() };
  }
  return { tipo: 'imediata', valorRecorrente, credito: 0, cobranca: valorRecorrente };
}

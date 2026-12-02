const PASSOS = ["Plano", "Conta", "Barbearia", "Resumo"];

/** Indicador do cadastro: 1 Plano, 2 Conta, 3 Barbearia, 4 Resumo. */
export function PassosCadastro({ atual }: { atual: 1 | 2 | 3 | 4 }) {
  return (
    <ol className="flex flex-wrap items-center justify-center gap-2" aria-label="Etapas do cadastro">
      {PASSOS.map((nome, i) => {
        const numero = i + 1;
        const feito = numero < atual;
        const ativo = numero === atual;
        return (
          <li
            key={nome}
            aria-current={ativo ? "step" : undefined}
            className={`text-xs font-bold px-3 py-1.5 rounded-full ${
              ativo
                ? "bg-[#B45A2B] text-white"
                : feito
                ? "bg-[#16A34A] text-white"
                : "bg-neutral-200 dark:bg-neutral-800 opacity-70"
            }`}
          >
            {numero} {nome}
            {feito ? " ✓" : ""}
          </li>
        );
      })}
    </ol>
  );
}

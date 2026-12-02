import * as React from "react";
import { useNavigate } from "react-router-dom";
import { SeletorPlanos } from "../../components/SeletorPlanos";
import { PassosCadastro } from "../../components/PassosCadastro";
import { gravarPlanoDoTeste, lerPlanoDoTeste, PLANO_TESTE_PADRAO, rotaOnboarding } from "../../lib/plano-teste";

/** Passo 1 do cadastro: escolher o plano do teste gratuito de 30 dias. */
export default function PaginaEscolherPlano() {
  const navigate = useNavigate();
  const selecionado = React.useMemo(() => lerPlanoDoTeste() ?? PLANO_TESTE_PADRAO, []);

  return (
    <div className="flex flex-col gap-8 py-4 max-w-5xl mx-auto w-full">
      <PassosCadastro atual={1} />
      <div className="text-center flex flex-col gap-2">
        <h1 className="text-2xl md:text-3xl font-extrabold tracking-tight">
          Escolha o plano para o seu teste de 30 dias
        </h1>
        <p className="text-sm opacity-70">
          Sem cartão. Você usa os recursos e limites do plano escolhido e pode trocar quando quiser.
        </p>
      </div>
      <SeletorPlanos
        modo="escolha"
        selecionado={selecionado}
        aoEscolher={(plano) => {
          gravarPlanoDoTeste(plano.identificador);
          navigate(rotaOnboarding(plano.identificador));
        }}
      />
    </div>
  );
}

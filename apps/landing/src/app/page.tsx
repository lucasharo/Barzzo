import { BaixarApps } from "../components/landing/baixar-apps";
import { Hero } from "../components/landing/hero";
import {
  ChamadaFinal,
  ComoFunciona,
  Duvidas,
  Influenciadores,
  ParaBarbearias,
  ParaClientes,
} from "../components/landing/secoes";
import { Planos } from "../components/landing/planos";
import { Revelar } from "../components/landing/revelar";

export default function PaginaInicial() {
  return (
    <>
      <Hero />
      <ComoFunciona />
      <ParaClientes />
      <ParaBarbearias />
      <Planos />
      <Influenciadores />
      <BaixarApps />
      <Duvidas />
      <ChamadaFinal />
      <Revelar />
    </>
  );
}

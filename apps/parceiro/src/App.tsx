import { Routes, Route, Navigate } from "react-router-dom";
import { OuvintePushWeb, RuntimeNativo } from "@barzzo/nativo";
import { NavegacaoParceiro } from "./components/navegacao-parceiro";
import PaginaBloqueios from "./pages/agenda/Bloqueios";
import PaginaAgenda from "./pages/agenda/Agenda";
import PaginaNovoAgendamento from "./pages/agendamentos/Novo";
import PaginaAssinatura from "./pages/assinatura/Assinatura";
import PaginaAvaliacoes from "./pages/avaliacoes/Avaliacoes";
import PaginaDetalhesCampanha from "./pages/campanhas/Detalhes";
import PaginaCampanhas from "./pages/campanhas/Campanhas";
import PaginaDetalhesCliente from "./pages/clientes/Detalhes";
import PaginaClientes from "./pages/clientes/Clientes";
import PaginaConfiguracoesPerfil from "./pages/configuracoes/Perfil";
import PaginaConfiguracoes from "./pages/configuracoes/Configuracoes";
import PaginaAceitarConvite from "./pages/convite/AceitarConvite";
import PaginaConvites from "./pages/convites/Convites";
import PaginaJornadaEquipe from "./pages/equipe/Jornada";
import PaginaDetalhesEquipe from "./pages/equipe/Detalhes";
import PaginaEquipe from "./pages/equipe/Equipe";
import PaginaGaleria from "./pages/galeria/Galeria";
import PaginaHorarios from "./pages/horarios/Horarios";
import PaginaInfluenciadorPainel from "./pages/influenciador/Painel";
import PaginaInfluenciadorCadastro from "./pages/influenciador/Cadastro";
import PaginaInfluenciadores from "./pages/influenciadores/Influenciadores";
import PaginaNotificacoes from "./pages/notificacoes/Notificacoes";
import PaginaOnboarding from "./pages/onboarding/Onboarding";
import PaginaEscolherPlano from "./pages/onboarding/EscolherPlano";
import PaginaInicialParceiro from "./pages/Home";
import PaginaPainel from "./pages/painel/Painel";
import PaginaDetalhesProduto from "./pages/produtos/Detalhes";
import PaginaProdutos from "./pages/produtos/Produtos";
import PaginaRelatorios from "./pages/relatorios/Relatorios";
import PaginaDetalhesServico from "./pages/servicos/Detalhes";
import PaginaServicos from "./pages/servicos/Servicos";
import PaginaUnidades from "./pages/unidades/Unidades";
import PaginaEntrarParceiro from "./pages/auth/Entrar";
import PaginaCadastroParceiro from "./pages/auth/Cadastro";
import PaginaRecuperarSenhaParceiro from "./pages/auth/RecuperarSenha";

export default function App() {
  const env = (import.meta as any).env ?? {};

  return (
    <>
      <OuvintePushWeb
        config={{
          apiKey: env.NEXT_PUBLIC_FIREBASE_API_KEY,
          authDomain: env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN,
          projectId: env.NEXT_PUBLIC_FIREBASE_PROJECT_ID,
          messagingSenderId: env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID,
          appId: env.NEXT_PUBLIC_FIREBASE_APP_ID,
        }}
      />
      <RuntimeNativo esquemaHost="parceiro" rotasRaiz={["/", "/painel", "/entrar"]} />
      <NavegacaoParceiro />
      <main className="flex-1 max-w-7xl w-full mx-auto px-3 sm:px-6 py-6 pb-28 md:pb-10">
        <Routes>
          <Route path="/agenda/bloqueios" element={<PaginaBloqueios />} />
          <Route path="/agenda" element={<PaginaAgenda />} />
          <Route path="/agendamentos/:id" element={<Navigate to="/agenda" replace />} />
          <Route path="/agendamentos/novo" element={<PaginaNovoAgendamento />} />
          <Route path="/assinatura" element={<PaginaAssinatura />} />
          <Route path="/avaliacoes" element={<PaginaAvaliacoes />} />
          <Route path="/campanhas/:id" element={<PaginaDetalhesCampanha />} />
          <Route path="/campanhas" element={<PaginaCampanhas />} />
          <Route path="/clientes/:id" element={<PaginaDetalhesCliente />} />
          <Route path="/clientes" element={<PaginaClientes />} />
          <Route path="/configuracoes/perfil" element={<PaginaConfiguracoesPerfil />} />
          <Route path="/configuracoes" element={<PaginaConfiguracoes />} />
          <Route path="/configuracoes/notificacoes" element={<PaginaNotificacoes />} />
          <Route path="/convite/:token" element={<PaginaAceitarConvite />} />
          <Route path="/convites" element={<PaginaConvites />} />
          <Route path="/equipe/:id/jornada" element={<PaginaJornadaEquipe />} />
          <Route path="/equipe/:id" element={<PaginaDetalhesEquipe />} />
          <Route path="/equipe" element={<PaginaEquipe />} />
          <Route path="/galeria" element={<PaginaGaleria />} />
          <Route path="/horarios" element={<PaginaHorarios />} />
          <Route path="/influenciador/cadastro" element={<PaginaInfluenciadorCadastro />} />
          <Route path="/influenciador/painel" element={<PaginaInfluenciadorPainel />} />
          <Route path="/influenciadores" element={<PaginaInfluenciadores />} />
          <Route path="/notificacoes" element={<PaginaNotificacoes />} />
          <Route path="/escolher-plano" element={<PaginaEscolherPlano />} />
          <Route path="/onboarding" element={<PaginaOnboarding />} />
          <Route path="/entrar" element={<PaginaEntrarParceiro />} />
          <Route path="/cadastro" element={<PaginaCadastroParceiro />} />
          <Route path="/recuperar-senha" element={<PaginaRecuperarSenhaParceiro />} />
          <Route path="/" element={<PaginaInicialParceiro />} />
          <Route path="/painel" element={<PaginaPainel />} />
          <Route path="/produtos/:id" element={<PaginaDetalhesProduto />} />
          <Route path="/produtos" element={<PaginaProdutos />} />
          <Route path="/relatorios" element={<PaginaRelatorios />} />
          <Route path="/servicos/:id" element={<PaginaDetalhesServico />} />
          <Route path="/servicos" element={<PaginaServicos />} />
          <Route path="/unidades" element={<PaginaUnidades />} />
          <Route path="*" element={<Navigate to="/painel" replace />} />
        </Routes>
      </main>
    </>
  );
}

import * as React from "react";
import { Link, useNavigate, useLocation } from "react-router-dom";
import {
  Menu,
  LayoutDashboard,
  Calendar,
  Clock,
  Users,
  Star,
  Scissors,
  ShoppingBag,
  Image as ImageIcon,
  Megaphone,
  Share2,
  BarChart3,
  CreditCard,
  UserCheck,
  Mail,
  Settings,
  Settings2,
  Bell,
  LogOut,
  LogIn,
  Store,
  Building2,
  Award,
} from "lucide-react";
import {
  Button,
  ThemeToggle,
  Drawer,
  BottomNav,
  BottomNavItem,
  Seletor,
} from "@barzzo/ui";
import { criarClienteSupabaseBrowser } from "@barzzo/supabase";
import {
  escolherUnidadeAtual,
  obterUnidades,
  situacaoFiliais,
  trocarUnidade,
  type UnidadeUsuario,
} from "../lib/unidade-atual";

export function NavegacaoParceiro() {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const [drawerAberto, setDrawerAberto] = React.useState(false);
  const [usuario, setUsuario] = React.useState<any>(null);
  const [unidades, setUnidades] = React.useState<UnidadeUsuario[]>([]);
  const [ehInfluenciador, setEhInfluenciador] = React.useState(false);

  React.useEffect(() => {
    const supabase = criarClienteSupabaseBrowser();
    supabase.auth.getSession().then(({ data: { session } }) => {
      setUsuario(session?.user ?? null);
    });

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) => {
      setUsuario(session?.user ?? null);
    });

    return () => subscription.unsubscribe();
  }, []);

  // Verificar se o usuário logado possui perfil de influenciador Barzzo
  React.useEffect(() => {
    if (!usuario) {
      setEhInfluenciador(false);
      return;
    }

    if (usuario.user_metadata?.tipo_cadastro === "influenciador") {
      setEhInfluenciador(true);
    }

    let ativo = true;
    const supabase = criarClienteSupabaseBrowser();
    (supabase.from("influenciadores") as any)
      .select("id")
      .eq("usuario_id", usuario.id)
      .is("barbearia_id", null)
      .maybeSingle()
      .then(({ data }: any) => {
        if (ativo && data?.id) {
          setEhInfluenciador(true);
        }
      });

    return () => {
      ativo = false;
    };
  }, [usuario?.id, usuario?.user_metadata?.tipo_cadastro]);

  // Unidades (matriz e filiais) do usuário logado, para o seletor e o item de menu.
  React.useEffect(() => {
    if (!usuario) {
      setUnidades([]);
      return;
    }
    let ativo = true;
    obterUnidades().then((lista) => {
      if (ativo) setUnidades(lista);
    });
    return () => {
      ativo = false;
    };
  }, [usuario?.id]);

  const unidadeAtual = escolherUnidadeAtual(unidades);
  const opcoesUnidades = unidades.map((u) => ({
    valor: u.id,
    rotulo: u.matriz_id ? `${u.nome} (filial)` : u.nome,
  }));
  const mostrarUnidades = unidades.length > 1 || situacaoFiliais(unidades).permiteFiliais;

  const ehSomenteInfluenciador =
    unidades.length === 0 &&
    (ehInfluenciador ||
      pathname.startsWith("/influenciador") ||
      usuario?.user_metadata?.tipo_cadastro === "influenciador");

  // Fechar drawer ao mudar de rota
  React.useEffect(() => {
    setDrawerAberto(false);
  }, [pathname]);

  const lidarComLogout = async () => {
    const supabase = criarClienteSupabaseBrowser();
    await supabase.auth.signOut();
    setUsuario(null);
    setEhInfluenciador(false);
    setDrawerAberto(false);
    navigate("/");
  };

  const secoesMenu = [
    {
      titulo: "Operação",
      itens: [
        { href: "/painel", rotulo: "Painel Geral", icone: LayoutDashboard },
        { href: "/agenda", rotulo: "Agenda de Horários", icone: Calendar },
        { href: "/agenda/bloqueios", rotulo: "Bloqueios de Horário", icone: Clock },
      ],
    },
    {
      titulo: "Atendimento & Catálogo",
      itens: [
        { href: "/clientes", rotulo: "Clientes", icone: Users },
        { href: "/servicos", rotulo: "Serviços", icone: Scissors },
        { href: "/produtos", rotulo: "Produtos", icone: ShoppingBag },
        { href: "/galeria", rotulo: "Galeria de Fotos", icone: ImageIcon },
        { href: "/avaliacoes", rotulo: "Avaliações", icone: Star },
      ],
    },
    {
      titulo: "Crescimento & Métricas",
      itens: [
        { href: "/relatorios", rotulo: "Relatórios & Faturamento", icone: BarChart3 },
        { href: "/campanhas", rotulo: "Campanhas & Cupons", icone: Megaphone },
        { href: "/influenciadores", rotulo: "Influenciadores & Afiliados", icone: Share2 },
      ],
    },
    {
      titulo: "Configurações",
      itens: [
        { href: "/configuracoes", rotulo: "Preferências da Conta", icone: Settings2 },
        { href: "/configuracoes/notificacoes", rotulo: "Notificações", icone: Bell },
        ...(mostrarUnidades ? [{ href: "/unidades", rotulo: "Unidades da Rede", icone: Building2 }] : []),
        { href: "/assinatura", rotulo: "Assinatura & Plano", icone: CreditCard },
        { href: "/horarios", rotulo: "Horários de Funcionamento", icone: Clock },
        { href: "/equipe", rotulo: "Profissionais & Equipe", icone: UserCheck },
        { href: "/convites", rotulo: "Convites de Membros", icone: Mail },
        { href: "/configuracoes/perfil", rotulo: "Dados da Barbearia", icone: Settings },
      ],
    },
  ];

  // Mesmos atalhos na barra superior (md+) e na barra inferior (< md); o resto fica no Menu.
  const itensDesktopTopo = [
    { href: "/painel", rotulo: "Painel" },
    { href: "/agenda", rotulo: "Agenda" },
    { href: "/clientes", rotulo: "Clientes" },
    { href: "/relatorios", rotulo: "Relatórios" },
  ];

  const botaoMenuTopo = (
    <button
      type="button"
      onClick={() => setDrawerAberto(true)}
      className="flex items-center gap-1.5 px-3 py-1.5 rounded-md text-sm font-medium hover:bg-neutral-100 dark:hover:bg-neutral-900 transition-colors"
    >
      <Menu className="h-4 w-4" />
      Menu
    </button>
  );

  return (
    <>
      {/* Header Parceiro / Influenciador */}
      <header className="fixed inset-x-0 top-0 z-40 w-full border-b border-neutral-200/80 dark:border-neutral-800/80 bg-white/90 dark:bg-[#0A0A0B]/90 backdrop-blur-md">
        <div className="max-w-7xl mx-auto px-4 h-16 flex items-center justify-between">
          <div className="flex items-center gap-4 lg:gap-6">
            <Link
              to={ehSomenteInfluenciador ? "/influenciador/painel" : (usuario ? "/painel" : "/")}
              className="flex shrink-0 items-center gap-2 px-2 py-1"
            >
              <img
                src="/marca/barzzo-logo-claro.webp"
                alt="Barzzo"
                width="116"
                height="35"
                className="h-8 w-auto object-contain dark:hidden"
              />
              <img
                src="/marca/barzzo-logo-escuro.webp"
                alt=""
                aria-hidden="true"
                width="116"
                height="35"
                className="hidden h-8 w-auto object-contain dark:block"
              />
              <span className="text-[11px] uppercase tracking-wider bg-[#B45A2B]/15 text-[#B45A2B] font-semibold px-2 py-0.5 rounded">
                {ehSomenteInfluenciador ? "Influenciador" : "Parceiro"}
              </span>
            </Link>

            {/* Menu Horizontal Desktop (telas >= lg) */}
            {ehSomenteInfluenciador ? (
              <nav className="hidden md:flex items-center gap-1 text-sm font-medium">
                <Link
                  to="/influenciador/painel"
                  className={`px-3 py-1.5 rounded-md transition-colors ${
                    pathname.startsWith("/influenciador")
                      ? "bg-[#B45A2B]/10 text-[#B45A2B] font-semibold"
                      : "hover:bg-neutral-100 dark:hover:bg-neutral-900"
                  }`}
                >
                  Painel
                </Link>
                {botaoMenuTopo}
              </nav>
            ) : usuario ? (
              <nav className="hidden md:flex items-center gap-1 text-sm font-medium">
                {itensDesktopTopo.map((item) => {
                  const ativo = pathname === item.href || pathname.startsWith(`${item.href}/`);
                  return (
                    <Link
                      key={item.href}
                      to={item.href}
                      className={`px-3 py-1.5 rounded-md transition-colors ${
                        ativo
                          ? "bg-[#B45A2B]/10 text-[#B45A2B] font-semibold"
                          : "hover:bg-neutral-100 dark:hover:bg-neutral-900"
                      }`}
                    >
                      {item.rotulo}
                    </Link>
                  );
                })}

                {botaoMenuTopo}
              </nav>
            ) : null}
          </div>

          <div className="flex items-center gap-2">
            {!usuario && (
              <div className="flex items-center gap-2">
                <Link to="/entrar">
                  <Button
                    variante="principal"
                    tamanho="sm"
                    leftIcon={<LogIn className="h-3.5 w-3.5" />}
                  >
                    Entrar
                  </Button>
                </Link>
              </div>
            )}

            <ThemeToggle />
          </div>
        </div>
      </header>
      {/* Reserva o espaço do header fixo */}
      <div aria-hidden="true" className="h-16" />

      {/* Drawer Completo (Mobile e Tablet, também acessível no desktop via 'Mais') */}
      <Drawer
        aberto={drawerAberto}
        aoFechar={() => setDrawerAberto(false)}
        titulo={ehSomenteInfluenciador ? "Portal do Influenciador" : "Menu do Parceiro"}
        descricao={
          ehSomenteInfluenciador
            ? "Gestão do seu perfil de influenciador e comissões"
            : "Painel de controle e configurações da barbearia"
        }
        posicao="direita"
        largura="w-84 max-w-[88vw]"
        rodape={
          usuario ? (
            <Button
              variante="cancelar-simples"
              tamanho="md"
              onClick={lidarComLogout}
              className="w-full flex items-center justify-center gap-2 text-sm"
              leftIcon={<LogOut className="h-4 w-4" />}
            >
              Sair do Painel
            </Button>
          ) : null
        }
      >
        {ehSomenteInfluenciador ? (
          <div className="flex flex-col gap-6 py-1">
            <div className="flex flex-col gap-1">
              <span className="text-[11px] font-bold uppercase tracking-wider text-neutral-500 dark:text-neutral-400 px-3 py-1">
                Influenciador Barzzo
              </span>
              <Link
                to="/influenciador/painel"
                className={`flex items-center gap-3 px-3 py-2 rounded-lg text-sm transition-colors ${
                  pathname.startsWith("/influenciador")
                    ? "bg-[#B45A2B]/15 text-[#B45A2B] font-semibold"
                    : "hover:bg-neutral-100 dark:hover:bg-neutral-900"
                }`}
              >
                <Award className="h-4 w-4 opacity-75 shrink-0" />
                <span>Painel do Influenciador</span>
              </Link>
            </div>

            <div className="flex flex-col gap-1">
              <span className="text-[11px] font-bold uppercase tracking-wider text-neutral-500 dark:text-neutral-400 px-3 py-1">
                Barbearias
              </span>
              <Link
                to="/onboarding"
                className="flex items-center gap-3 px-3 py-2 rounded-lg text-sm hover:bg-neutral-100 dark:hover:bg-neutral-900 transition-colors"
              >
                <Store className="h-4 w-4 opacity-75 shrink-0" />
                <span>Cadastrar Barbearia</span>
              </Link>
            </div>
          </div>
        ) : usuario ? (
          <div className="flex flex-col gap-6 py-1">
            {unidades.length > 1 && unidadeAtual && (
              <div className="flex flex-col gap-1.5 px-3">
                <span className="text-[11px] font-bold uppercase tracking-wider text-neutral-500 dark:text-neutral-400">
                  Unidade em uso
                </span>
                <Seletor
                  valor={unidadeAtual.id}
                  aoMudar={(id) => trocarUnidade(id)}
                  opcoes={opcoesUnidades}
                  icone={<Building2 className="h-4 w-4" />}
                  className="w-full"
                />
              </div>
            )}
            {secoesMenu.map((secao) => (
              <div key={secao.titulo} className="flex flex-col gap-1">
                <span className="text-[11px] font-bold uppercase tracking-wider text-neutral-500 dark:text-neutral-400 px-3 py-1">
                  {secao.titulo}
                </span>
                {secao.itens.map((item) => {
                  const Icone = item.icone;
                  const ativo =
                    pathname === item.href ||
                    (item.href !== "/painel" && pathname.startsWith(`${item.href}/`));
                  return (
                    <Link
                      key={item.href}
                      to={item.href}
                      className={`flex items-center gap-3 px-3 py-2 rounded-lg text-sm transition-colors ${
                        ativo
                          ? "bg-[#B45A2B]/15 text-[#B45A2B] font-semibold"
                          : "hover:bg-neutral-100 dark:hover:bg-neutral-900"
                      }`}
                    >
                      <Icone className="h-4 w-4 opacity-75 shrink-0" />
                      <span>{item.rotulo}</span>
                    </Link>
                  );
                })}
              </div>
            ))}
          </div>
        ) : null}
      </Drawer>

      {/* Bottom Navigation Bar Mobile (< md) */}
      {usuario && (
      <BottomNav>
        {ehSomenteInfluenciador ? (
          <>
            <BottomNavItem
              icone={Award}
              rotulo="Painel"
              ativo={pathname.startsWith("/influenciador")}
              onClick={() => navigate("/influenciador/painel")}
            />
            <BottomNavItem
              icone={Menu}
              rotulo="Menu"
              ativo={drawerAberto}
              onClick={() => setDrawerAberto(true)}
            />
          </>
        ) : usuario ? (
          <>
            <BottomNavItem
              icone={LayoutDashboard}
              rotulo="Painel"
              ativo={pathname === "/painel"}
              onClick={() => navigate("/painel")}
            />
            <BottomNavItem
              icone={Calendar}
              rotulo="Agenda"
              ativo={pathname === "/agenda" || pathname.startsWith("/agenda/")}
              onClick={() => navigate("/agenda")}
            />
            <BottomNavItem
              icone={Users}
              rotulo="Clientes"
              ativo={pathname === "/clientes" || pathname.startsWith("/clientes/")}
              onClick={() => navigate("/clientes")}
            />
            <BottomNavItem
              icone={BarChart3}
              rotulo="Relatórios"
              ativo={pathname === "/relatorios"}
              onClick={() => navigate("/relatorios")}
            />
            <BottomNavItem
              icone={Menu}
              rotulo="Menu"
              ativo={drawerAberto}
              onClick={() => setDrawerAberto(true)}
            />
          </>
        ) : null}
      </BottomNav>
      )}
    </>
  );
}

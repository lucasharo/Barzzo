import * as React from "react";
import { Link, Navigate, useNavigate, useSearchParams } from "react-router-dom";
import {
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Input,
  InputMascarado,
  Label,
  Alert,
  AlertDescription,
  LoadingSpinner,
} from "@barzzo/ui";
import { esquemaCriarBarbearia } from "@barzzo/validacoes";
import {
  buscarEnderecoPorCep,
  formatarCep,
  formatarDocumento,
  formatarTelefone,
  limparTelefone,
  traduzirErro,
} from "@barzzo/utilitarios";
import { criarClienteSupabaseBrowser } from "@barzzo/supabase";
import { PassosCadastro } from "../../components/PassosCadastro";
import { gravarPlanoDoTeste, lerPlanoDoTeste, rotaOnboarding } from "../../lib/plano-teste";
import { CheckCircle2, Store, MapPin, Users, ArrowRight, LogIn, UserPlus } from "lucide-react";

export default function PaginaOnboarding() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  // Plano do teste de 30 dias, escolhido antes do cadastro (URL ou última escolha da sessão).
  const planoEscolhido = lerPlanoDoTeste(searchParams.get("plano"));
  const [dadosPlano, setDadosPlano] = React.useState<{ id: string; nome: string; preco_mensal: number } | null>(null);
  const [carregandoSessao, setCarregandoSessao] = React.useState(true);
  const [usuario, setUsuario] = React.useState<any>(null);
  const [barbeariaExistente, setBarbeariaExistente] = React.useState<any>(null);

  const [etapa, setEtapa] = React.useState<1 | 2 | 3>(1);
  const [carregando, setCarregando] = React.useState(false);
  const [erro, setErro] = React.useState<string | null>(null);

  // Dados Etapa 1
  const [nome, setNome] = React.useState("");
  const [slug, setSlug] = React.useState("");
  const [documento, setDocumento] = React.useState("");

  // Dados Etapa 2
  const [telefone, setTelefone] = React.useState("");
  const [email, setEmail] = React.useState("");
  const [endereco, setEndereco] = React.useState("");
  const [numero, setNumero] = React.useState("");
  const [bairro, setBairro] = React.useState("");
  const [cidade, setCidade] = React.useState("");
  const [estado, setEstado] = React.useState("SP");
  const [cep, setCep] = React.useState("");
  const [buscandoCep, setBuscandoCep] = React.useState(false);
  const [avisoCep, setAvisoCep] = React.useState<string | null>(null);

  // O banco guarda rua e número juntos em `endereco`; na tela são campos separados.
  const enderecoCompleto = [endereco.trim(), numero.trim()].filter(Boolean).join(", ");

  // Preenche logradouro, bairro, cidade e UF assim que o CEP completo é digitado.
  React.useEffect(() => {
    const digitos = cep.replace(/\D/g, "");
    setAvisoCep(null);
    if (digitos.length !== 8) {
      setBuscandoCep(false);
      return;
    }

    const controle = new AbortController();
    setBuscandoCep(true);
    buscarEnderecoPorCep(digitos, controle.signal).then((resultado) => {
      if (controle.signal.aborted) return;
      setBuscandoCep(false);
      if (!resultado.ok) {
        setAvisoCep(
          resultado.motivo === "nao_encontrado"
            ? "CEP não encontrado. Confira o CEP ou preencha o endereço manualmente."
            : "Não foi possível consultar o CEP agora. Preencha o endereço manualmente."
        );
        return;
      }
      const { logradouro, bairro: novoBairro, cidade: novaCidade, estado: novoEstado } = resultado.endereco;
      if (logradouro) setEndereco(logradouro);
      if (novoBairro) setBairro(novoBairro);
      if (novaCidade) setCidade(novaCidade);
      if (novoEstado) setEstado(novoEstado);
    });

    return () => controle.abort();
  }, [cep]);

  React.useEffect(() => {
    if (!planoEscolhido) return;
    gravarPlanoDoTeste(planoEscolhido);
    (criarClienteSupabaseBrowser().from("planos") as any)
      .select("id, nome, preco_mensal")
      .eq("identificador", planoEscolhido)
      .maybeSingle()
      .then(({ data }: { data: { id: string; nome: string; preco_mensal: number } | null }) => setDadosPlano(data));
  }, [planoEscolhido]);

  React.useEffect(() => {
    async function verificarSessao() {
      try {
        setCarregandoSessao(true);
        const supabase = criarClienteSupabaseBrowser();
        const {
          data: { session },
        } = await supabase.auth.getSession();

        if (session?.user) {
          setUsuario(session.user);
          if (session.user.email && !email) {
            setEmail(session.user.email);
          }

          // Verificar se já possui barbearia vinculada
          const { data: membro } = await supabase
            .from("membros_barbearia")
            .select("barbearia_id, barbearias (id, nome, slug)")
            .eq("usuario_id", session.user.id)
            .limit(1)
            .maybeSingle();

          if (membro?.barbearias) {
            setBarbeariaExistente(membro.barbearias);
          }
        } else {
          setUsuario(null);
        }
      } catch {
        // Silencioso
      } finally {
        setCarregandoSessao(false);
      }
    }

    verificarSessao();
  }, []);

  const gerarSlugAutomatico = (valorNome: string) => {
    setNome(valorNome);
    const slugLimpo = valorNome
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/(^-|-$)+/g, "");
    setSlug(slugLimpo);
  };

  const avancarParaEtapa2 = (e: React.FormEvent) => {
    e.preventDefault();
    setErro(null);

    if (!nome.trim() || nome.length < 2) {
      setErro("Informe o nome da sua barbearia (mínimo 2 caracteres).");
      return;
    }
    if (!slug.trim()) {
      setErro("Defina um identificador (slug) exclusivo.");
      return;
    }
    setEtapa(2);
  };

  const avancarParaEtapa3 = (e: React.FormEvent) => {
    e.preventDefault();
    setErro(null);

    const validacao = esquemaCriarBarbearia.safeParse({
      nome,
      slug,
      telefone: limparTelefone(telefone) || undefined,
      email: email || undefined,
      endereco: enderecoCompleto,
      bairro,
      cidade,
      estado,
      cep: cep.replace(/\D/g, "") || undefined,
    });

    if (!validacao.success) {
      setErro(validacao.error.errors[0]?.message || "Verifique os dados informados.");
      return;
    }

    setEtapa(3);
  };

  const finalizarOnboarding = async (destino: string = "/painel") => {
    setErro(null);
    setCarregando(true);

    try {
      const supabase = criarClienteSupabaseBrowser();
      const {
        data: { session },
      } = await supabase.auth.getSession();

      if (!session) {
        setErro("Você precisa estar autenticado para criar a barbearia.");
        return;
      }

      // Executar RPC atômica: cria a barbearia, inicializa o trial de 30 dias e adiciona o usuário como dono
      const { data: barbeariaId, error: rpcError } = await supabase.rpc(
        "criar_barbearia_com_dono",
        {
          p_nome: nome,
          p_slug: slug,
          p_telefone: limparTelefone(telefone) || null,
          p_email: email || null,
          p_endereco: enderecoCompleto || null,
          p_bairro: bairro || null,
          p_cidade: cidade || null,
          p_estado: estado || null,
          p_cep: cep.replace(/\D/g, "") || null,
          p_documento: documento.replace(/\D/g, "") || null,
        }
      );

      if (rpcError) {
        if (rpcError.message.includes("barbearias_slug_key")) {
          setErro("Este identificador (slug) já está em uso por outra barbearia.");
        } else if (rpcError.message.includes("uq_barbearias_documento_cpf")) {
          setErro("Já existe um cadastro com este CPF. Faça login com a conta associada ou use “Esqueci minha senha” para recuperar o acesso.");
        } else if (rpcError.message.includes("já possui uma barbearia")) {
          setErro("Você já possui uma barbearia. Para abrir outra unidade, cadastre uma filial em Unidades da Rede (disponível conforme o seu plano).");
        } else {
          setErro(traduzirErro(rpcError, "Não foi possível concluir o cadastro da barbearia."));
        }
        return;
      }

      // Concluir onboarding
      await supabase
        .from("barbearias")
        .update({ onboarding_concluido: true, ...(dadosPlano?.id ? { plano_trial_id: dadosPlano.id } : {}) })
        .eq("id", barbeariaId);

      navigate(destino);
    } catch {
      setErro("Falha ao concluir onboarding. Tente novamente.");
    } finally {
      setCarregando(false);
    }
  };

  // Sem plano escolhido, o cadastro começa pela escolha do plano do teste.
  if (!planoEscolhido) return <Navigate to="/escolher-plano" replace />;

  const retornoOnboarding = encodeURIComponent(rotaOnboarding(planoEscolhido));

  if (carregandoSessao) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center py-20 gap-3">
        <LoadingSpinner tamanho="lg" className="text-[#B45A2B]" />
        <p className="text-sm opacity-70">Verificando credenciais de parceiro...</p>
      </div>
    );
  }

  // Se o usuário NÃO está logado, orienta para login ou cadastro antes de preencher o formulário
  if (!usuario) {
    return (
      <div className="flex-1 max-w-5xl mx-auto w-full py-10 flex flex-col items-center text-center gap-8">
        <PassosCadastro atual={2} />
        <Store className="h-20 w-20 text-[#B45A2B]" />

        <div className="flex flex-col gap-2">
          <h1 className="text-3xl md:text-4xl font-extrabold tracking-tight">
            Cadastre sua Barbearia no Barzzo
          </h1>
          <p className="text-base opacity-75 max-w-2xl mx-auto">
            Para ativar seu <strong>teste gratuito de 30 dias</strong> e vincular sua barbearia com segurança, você precisa estar conectado à sua conta de parceiro.
          </p>
        </div>

        <div className="w-full flex items-center justify-between gap-3 rounded-xl border border-neutral-200 dark:border-neutral-800 bg-neutral-50/50 dark:bg-neutral-900/50 p-5 text-left text-sm">
          <div>
            <span className="opacity-70 block">Plano do teste</span>
            <strong className="text-lg">{dadosPlano?.nome.replace(/^Plano\s+/i, "") ?? "..."}</strong>
            {dadosPlano && (
              <span className="opacity-70">
                {" "}
                · depois do teste {new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(dadosPlano.preco_mensal)}/mês
              </span>
            )}
          </div>
          <Link to="/escolher-plano" className="font-semibold text-[#B45A2B] hover:underline">
            Trocar
          </Link>
        </div>

        <div className="w-full flex flex-col sm:flex-row gap-3 justify-center pt-2">
          <Link to={`/entrar?retorno=${retornoOnboarding}`} className="w-full sm:w-auto">
            <Button variante="principal" tamanho="lg" className="w-full gap-2 min-h-[56px] px-8 text-base">
              <LogIn className="h-5 w-5" /> Já tenho conta (Entrar)
            </Button>
          </Link>
          <Link to={`/cadastro?retorno=${retornoOnboarding}`} className="w-full sm:w-auto">
            <Button variante="secundario" tamanho="lg" className="w-full gap-2 min-h-[56px] px-8 text-base">
              <UserPlus className="h-5 w-5" /> Criar conta grátis
            </Button>
          </Link>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-5 w-full mt-2 text-left">
          <div className="p-6 rounded-xl border border-neutral-200 dark:border-neutral-800 bg-neutral-50/50 dark:bg-neutral-900/50">
            <span className="font-bold text-base text-[#B45A2B] block mb-1">30 Dias Grátis</span>
            <span className="text-sm opacity-70">Acesso completo sem necessidade de cartão de crédito.</span>
          </div>
          <div className="p-6 rounded-xl border border-neutral-200 dark:border-neutral-800 bg-neutral-50/50 dark:bg-neutral-900/50">
            <span className="font-bold text-base text-[#B45A2B] block mb-1">Gestão da Equipe</span>
            <span className="text-sm opacity-70">Agendas individuais, serviços e comissões automáticas.</span>
          </div>
          <div className="p-6 rounded-xl border border-neutral-200 dark:border-neutral-800 bg-neutral-50/50 dark:bg-neutral-900/50">
            <span className="font-bold text-base text-[#B45A2B] block mb-1">Sem Complicação</span>
            <span className="text-sm opacity-70">Seus clientes agendam direto pelo app sem login inicial.</span>
          </div>
        </div>
      </div>
    );
  }

  // Se o usuário já possui uma barbearia cadastrada
  if (barbeariaExistente && etapa === 1 && !nome) {
    return (
      <div className="flex-1 max-w-lg mx-auto w-full py-12 flex flex-col items-center text-center gap-6">
        <Store className="h-14 w-14 text-[#B45A2B]" />
        <div className="flex flex-col gap-2">
          <h1 className="text-2xl font-bold">Barbearia já cadastrada</h1>
          <p className="text-sm opacity-70">
            Sua conta já é proprietária da barbearia <strong>{barbeariaExistente.nome}</strong>.
          </p>
        </div>

        <div className="flex flex-col sm:flex-row gap-3 w-full justify-center">
          <Link to="/painel" className="w-full sm:w-auto">
            <Button variante="principal" tamanho="lg" className="w-full">
              Ir para o Painel Geral
            </Button>
          </Link>
          <Button
            variante="secundario"
            tamanho="lg"
            className="w-full sm:w-auto"
            onClick={() => setBarbeariaExistente(null)}
          >
            Cadastrar outra unidade
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex-1 max-w-2xl mx-auto w-full py-4 flex flex-col gap-8">
      <PassosCadastro atual={etapa === 3 ? 4 : 3} />
      {/* Indicador de progresso */}
      <div className="flex flex-col gap-2">
        <div className="flex items-center justify-between">
          <h1 className="text-2xl md:text-3xl font-bold">Onboarding da sua Barbearia</h1>
          <span className="text-xs px-2.5 py-1 rounded bg-[#B45A2B]/10 text-[#B45A2B] font-semibold">
            Passo {etapa} de 3
          </span>
        </div>
        <p className="text-sm opacity-70">
          Configure a sua barbearia para começar a gerenciar sua equipe e receber agendamentos.
        </p>

        {usuario && (
          <div className="text-xs opacity-75 mt-1">
            Conectado como: <strong>{usuario.email}</strong>
          </div>
        )}

        <div className="grid grid-cols-3 gap-2 mt-2">
          <div
            className={`h-2 rounded-full transition-all ${
              etapa >= 1 ? "bg-[#B45A2B]" : "bg-neutral-200 dark:bg-neutral-800"
            }`}
          />
          <div
            className={`h-2 rounded-full transition-all ${
              etapa >= 2 ? "bg-[#B45A2B]" : "bg-neutral-200 dark:bg-neutral-800"
            }`}
          />
          <div
            className={`h-2 rounded-full transition-all ${
              etapa >= 3 ? "bg-[#B45A2B]" : "bg-neutral-200 dark:bg-neutral-800"
            }`}
          />
        </div>
      </div>

      {erro && (
        <Alert variante="erro">
          <AlertDescription>{erro}</AlertDescription>
        </Alert>
      )}

      {/* Etapa 1: Dados Institucionais */}
      {etapa === 1 && (
        <Card camada="primaria">
          <CardHeader>
            <div className="flex items-center gap-2">
              <Store className="h-5 w-5 text-[#B45A2B]" />
              <CardTitle className="text-xl">Passo 1: Identificação</CardTitle>
            </div>
            <CardDescription>
              Defina o nome de exibição e o link amigável da barbearia.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={avancarParaEtapa2} className="flex flex-col gap-4">
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="nome" obrigatorio>
                  Nome da Barbearia
                </Label>
                <Input
                  id="nome"
                  type="text"
                  placeholder="Ex: Barbearia do Mestre"
                  value={nome}
                  onChange={(e) => gerarSlugAutomatico(e.target.value)}
                  required
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <Label htmlFor="slug" obrigatorio>
                  Identificador / URL Amigável
                </Label>
                <div className="flex flex-col sm:flex-row sm:items-center gap-1.5 text-sm">
                  <span className="opacity-60 font-medium">barzzo.io/</span>
                  <Input
                    id="slug"
                    type="text"
                    placeholder="barbearia-do-mestre"
                    value={slug}
                    onChange={(e) => setSlug(e.target.value)}
                    required
                    className="flex-1"
                  />
                </div>
                <span className="text-xs opacity-60">
                  Apenas letras minúsculas, números e hífens.
                </span>
              </div>

              <div className="flex flex-col gap-1.5">
                <Label htmlFor="documento">CNPJ ou CPF (opcional)</Label>
                <InputMascarado
                  id="documento"
                  type="text"
                  inputMode="numeric"
                  placeholder="00.000.000/0001-00"
                  value={documento}
                  mascara={formatarDocumento}
                  onChangeValor={setDocumento}
                />
              </div>

              <Button
                type="submit"
                variante="principal"
                tamanho="md"
                className="mt-2 self-end"
              >
                Próximo: Endereço & Contato <ArrowRight className="ml-1 h-4 w-4" />
              </Button>
            </form>
          </CardContent>
        </Card>
      )}

      {/* Etapa 2: Endereço & Contato */}
      {etapa === 2 && (
        <Card camada="primaria">
          <CardHeader>
            <div className="flex items-center gap-2">
              <MapPin className="h-5 w-5 text-[#B45A2B]" />
              <CardTitle className="text-xl">Passo 2: Localização e Contato</CardTitle>
            </div>
            <CardDescription>
              Informações para os clientes encontrarem sua barbearia.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={avancarParaEtapa3} className="flex flex-col gap-4">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="telefone">Telefone / WhatsApp</Label>
                  <InputMascarado
                    id="telefone"
                    type="tel"
                    placeholder="(11) 99999-9999"
                    value={telefone}
                    mascara={formatarTelefone}
                    onChangeValor={setTelefone}
                  />
                </div>

                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="email">E-mail de Contato</Label>
                  <Input
                    id="email"
                    type="email"
                    placeholder="contato@barbearia.com"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                  />
                </div>
              </div>

              <div className="flex flex-col gap-1.5 md:w-1/3">
                <Label htmlFor="cep">CEP</Label>
                <InputMascarado
                  id="cep"
                  type="text"
                  inputMode="numeric"
                  autoComplete="postal-code"
                  placeholder="00000-000"
                  value={cep}
                  mascara={formatarCep}
                  onChangeValor={setCep}
                  aria-describedby="cep-status"
                />
                <p id="cep-status" role="status" className="text-xs opacity-70 min-h-4">
                  {buscandoCep ? "Buscando endereço..." : avisoCep}
                </p>
              </div>

              <div className="grid grid-cols-3 gap-4">
                <div className="flex flex-col gap-1.5 col-span-2">
                  <Label htmlFor="endereco">Endereço</Label>
                  <Input
                    id="endereco"
                    type="text"
                    autoComplete="address-line1"
                    placeholder="Rua Augusta"
                    value={endereco}
                    onChange={(e) => setEndereco(e.target.value)}
                  />
                </div>

                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="numero">Número</Label>
                  <Input
                    id="numero"
                    type="text"
                    placeholder="1500"
                    value={numero}
                    onChange={(e) => setNumero(e.target.value)}
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 md:grid-cols-3 gap-4">
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="bairro">Bairro</Label>
                  <Input
                    id="bairro"
                    type="text"
                    placeholder="Consolação"
                    value={bairro}
                    onChange={(e) => setBairro(e.target.value)}
                  />
                </div>

                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="cidade">Cidade</Label>
                  <Input
                    id="cidade"
                    type="text"
                    placeholder="São Paulo"
                    value={cidade}
                    onChange={(e) => setCidade(e.target.value)}
                  />
                </div>

                <div className="flex flex-col gap-1.5 col-span-2 md:col-span-1">
                  <Label htmlFor="estado">UF</Label>
                  <Input
                    id="estado"
                    type="text"
                    maxLength={2}
                    placeholder="SP"
                    value={estado}
                    onChange={(e) => setEstado(e.target.value.toUpperCase())}
                  />
                </div>
              </div>

              <div className="flex items-center justify-between pt-2">
                <Button
                  type="button"
                  variante="fantasma"
                  tamanho="sm"
                  onClick={() => setEtapa(1)}
                >
                  Voltar
                </Button>
                <Button type="submit" variante="principal" tamanho="md">
                  Próximo: Equipe <ArrowRight className="ml-1 h-4 w-4" />
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      )}

      {/* Etapa 3: Equipe Inicial & Conclusão */}
      {etapa === 3 && (
        <Card camada="primaria">
          <CardHeader>
            <div className="flex items-center gap-2">
              <Users className="h-5 w-5 text-[#B45A2B]" />
              <CardTitle className="text-xl">Passo 3: Resumo e Teste Gratuito</CardTitle>
            </div>
            <CardDescription>
              Confira o resumo do seu cadastro. Você pode convidar mais barbeiros a qualquer momento.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-6">
            <div className="p-4 rounded-lg bg-[#16A34A]/10 border border-[#16A34A]/30 flex items-start gap-3">
              <CheckCircle2 className="h-5 w-5 text-[#16A34A] shrink-0 mt-0.5" />
              <div className="flex flex-col text-sm">
                <span className="font-semibold text-[#16A34A]">Teste Gratuito de 30 Dias Ativado</span>
                <span className="opacity-80">
                  Sua barbearia recebe 30 dias de acesso completo sem necessidade de cartão de crédito.
                </span>
              </div>
            </div>

            <div className="p-4 rounded-lg bg-[#B45A2B]/10 border border-[#B45A2B]/30 flex items-start gap-3">
              <Users className="h-5 w-5 text-[#B45A2B] shrink-0 mt-0.5" />
              <div className="flex flex-col text-sm">
                <span className="font-semibold text-[#B45A2B]">Você foi cadastrado automaticamente como profissional</span>
                <span className="opacity-80">
                  Como proprietário, seus dados já foram utilizados para criar seu perfil profissional. Para que sua barbearia fique visível nas buscas dos clientes, será necessário apenas cadastrar seus horários de atendimento no painel.
                </span>
              </div>
            </div>

            <div className="flex flex-col gap-2">
              <span className="text-sm font-semibold">Adicionar outro barbeiro / profissional (opcional)</span>
              <Button
                type="button"
                variante="secundario"
                tamanho="md"
                disabled={carregando}
                onClick={() => finalizarOnboarding("/equipe?novo=1")}
                className="w-full gap-2 min-h-[48px]"
              >
                <UserPlus className="h-5 w-5" /> Cadastrar profissional agora
              </Button>
              <span className="text-xs opacity-60">
                Conclui o cadastro da barbearia e abre a tela de novo profissional. Você também pode gerenciar a equipe a qualquer momento pelo menu Equipe.
              </span>
            </div>

            <div className="flex items-center justify-between pt-2 border-t border-neutral-200 dark:border-neutral-800">
              <Button
                type="button"
                variante="fantasma"
                tamanho="sm"
                onClick={() => setEtapa(2)}
                disabled={carregando}
              >
                Voltar
              </Button>
              <Button
                type="button"
                variante="principal"
                tamanho="md"
                carregando={carregando}
                onClick={() => finalizarOnboarding()}
              >
                Concluir e Abrir Painel
              </Button>
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
}

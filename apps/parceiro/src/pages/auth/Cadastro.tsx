import * as React from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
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
} from "@barzzo/ui";
import { esquemaCadastro } from "@barzzo/validacoes";
import { formatarTelefone, limparTelefone, traduzirErro, urlRedirectAutenticacao } from "@barzzo/utilitarios";
import { criarClienteSupabaseBrowser } from "@barzzo/supabase";
import { PassosCadastro } from "../../components/PassosCadastro";
import { Store, Award, UserPlus, Mail, LogIn, KeyRound } from "lucide-react";
import { URL_WEB_PARCEIRO } from "../../lib/api";

export default function PaginaCadastroParceiro() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const retornoUrl = searchParams.get("retorno");
  const ehInfluenciador = Boolean(retornoUrl?.includes("influenciador"));

  const [nome, setNome] = React.useState("");
  const [email, setEmail] = React.useState("");
  const [telefone, setTelefone] = React.useState("");
  const [senha, setSenha] = React.useState("");
  const [confirmarSenha, setConfirmarSenha] = React.useState("");
  const [carregando, setCarregando] = React.useState(false);
  const [erro, setErro] = React.useState<string | null>(null);
  const [sucesso, setSucesso] = React.useState<string | null>(null);
  const [limiteEnvioEmail, setLimiteEnvioEmail] = React.useState(false);
  const [cadastroExistente, setCadastroExistente] = React.useState(false);

  function abrirConfirmacao() {
    const parametrosLogin = new URLSearchParams({
      confirmacao: "pendente",
      retorno: retornoUrl || "/onboarding",
    });
    navigate(`/entrar?${parametrosLogin.toString()}`, {
      state: { email: email.trim(), ehInfluenciador },
    });
  }

  const lidarComCadastro = async (e: React.FormEvent) => {
    e.preventDefault();
    setErro(null);
    setSucesso(null);
    setLimiteEnvioEmail(false);
    setCadastroExistente(false);

    const telefoneLimpo = limparTelefone(telefone);

    // Validação com Zod
    const resultadoValidacao = esquemaCadastro.safeParse({
      nome,
      email,
      telefone: telefoneLimpo ? telefoneLimpo : undefined,
      senha,
      confirmarSenha,
    });

    if (!resultadoValidacao.success) {
      setErro(resultadoValidacao.error.errors[0]?.message || "Dados inválidos");
      return;
    }

    try {
      setCarregando(true);
      const supabase = criarClienteSupabaseBrowser();
      const destino = retornoUrl || "/onboarding";
      const emailRedirectTo = urlRedirectAutenticacao(destino, URL_WEB_PARCEIRO);

      const { data, error } = await supabase.auth.signUp({
        email,
        password: senha,
        options: {
          emailRedirectTo,
          data: {
            nome,
            telefone: telefoneLimpo || null,
            tipo_cadastro: ehInfluenciador ? "influenciador" : "barbearia",
          },
        },
      });

      if (error) {
        const mensagemErro = error.message?.toLowerCase() ?? "";
        const contaExistente =
          error.code === "user_already_exists" ||
          mensagemErro.includes("already registered");
        setCadastroExistente(contaExistente);
        setLimiteEnvioEmail(
          error.code === "over_email_send_rate_limit" ||
            mensagemErro.includes("email rate limit exceeded") ||
            mensagemErro.includes("over_email_send_rate_limit")
        );
        setErro(
          contaExistente
            ? "Já existe uma conta com este e-mail. Faça login ou use “Esqueci minha senha” para recuperar o acesso."
            : traduzirErro(error, "Não foi possível criar sua conta. Verifique os dados informados.")
        );
        return;
      }

      // Com proteção contra enumeração no Supabase Auth, um e-mail existente pode
      // retornar um usuário sem identidades em vez de um erro explícito.
      if (data.user && data.user.identities?.length === 0) {
        setCadastroExistente(true);
        setErro("Já existe uma conta com este e-mail. Faça login ou use “Esqueci minha senha” para recuperar o acesso.");
        return;
      }

      if (data.session) {
        setSucesso(
          ehInfluenciador
            ? "Conta criada com sucesso! Redirecionando..."
            : "Conta de parceiro criada com sucesso! Redirecionando para o onboarding..."
        );
        setTimeout(() => {
          navigate(destino);
        }, 800);
      } else if (data.user) {
        const parametrosLogin = new URLSearchParams({ confirmacao: "pendente", retorno: destino });
        navigate(`/entrar?${parametrosLogin.toString()}`, { state: { email, ehInfluenciador } });
      }
    } catch {
      setErro("Ocorreu um erro ao criar a conta. Tente novamente.");
    } finally {
      setCarregando(false);
    }
  };

  return (
    <div className="flex-1 flex flex-col items-center justify-center gap-6 py-10 px-4">
      {/* Cadastro de barbearia: mostra em que passo está (2 Conta). */}
      {retornoUrl?.startsWith("/onboarding") && <PassosCadastro atual={2} />}
      <Card camada="primaria" className="w-full max-w-md">
        <CardHeader className="text-center">
          <div className="flex justify-center mb-2">
            {ehInfluenciador ? (
              <Award className="h-10 w-10 text-[#B45A2B]" />
            ) : (
              <Store className="h-10 w-10 text-[#B45A2B]" />
            )}
          </div>
          <CardTitle className="text-2xl font-bold">
            {ehInfluenciador ? "Crie sua conta de Influenciador" : "Cadastre sua Barbearia"}
          </CardTitle>
          <CardDescription>
            {ehInfluenciador
              ? "Crie sua conta para divulgar o Barzzo, solicitar seu cupom oficial e receber comissões automáticas."
              : "Crie sua conta de parceiro e ganhe 30 dias de teste gratuito sem taxa de adesão."}
          </CardDescription>
        </CardHeader>

        <CardContent>
          {erro && (
            <div className="mb-4">
              <Alert variante="erro">
                <div className="flex flex-col items-start gap-3">
                  <AlertDescription>{erro}</AlertDescription>
                  {cadastroExistente && (
                    <div className="flex w-full flex-col gap-2">
                      <Button
                        type="button"
                        variante="secundario"
                        tamanho="md"
                        className="w-full"
                        leftIcon={<LogIn className="h-4 w-4" />}
                        onClick={() => navigate(retornoUrl ? `/entrar?retorno=${encodeURIComponent(retornoUrl)}` : "/entrar", { state: { email: email.trim(), ehInfluenciador } })}
                      >
                        Fazer login
                      </Button>
                      <Button
                        type="button"
                        variante="secundario"
                        tamanho="md"
                        className="w-full"
                        leftIcon={<KeyRound className="h-4 w-4" />}
                        onClick={() => navigate("/recuperar-senha", { state: { email: email.trim() } })}
                      >
                        Recuperar senha
                      </Button>
                    </div>
                  )}
                  {limiteEnvioEmail && (
                    <>
                      <p className="text-sm opacity-90">
                        A confirmação é feita por link, não por código. Se o cadastro já foi iniciado, acesse a tela de confirmação para solicitar outro envio quando o limite liberar.
                      </p>
                      <Button
                        type="button"
                        variante="secundario"
                        tamanho="md"
                        className="w-full"
                        leftIcon={<Mail className="h-4 w-4" />}
                        onClick={abrirConfirmacao}
                      >
                        Ir para confirmação do e-mail
                      </Button>
                    </>
                  )}
                </div>
              </Alert>
            </div>
          )}

          {sucesso && (
            <Alert variante="sucesso" className="mb-4">
              <AlertDescription>{sucesso}</AlertDescription>
            </Alert>
          )}

          <form onSubmit={lidarComCadastro} className="flex flex-col gap-4">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="nome" obrigatorio>
                {ehInfluenciador ? "Seu Nome Completo" : "Nome do Responsável"}
              </Label>
              <Input
                id="nome"
                type="text"
                placeholder={ehInfluenciador ? "Seu nome ou nome artístico" : "Seu nome completo"}
                value={nome}
                onChange={(e) => setNome(e.target.value)}
                autoComplete="name"
                disabled={carregando}
                required
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="email" obrigatorio>
                {ehInfluenciador ? "Seu E-mail" : "E-mail Profissional"}
              </Label>
              <Input
                id="email"
                type="email"
                placeholder={ehInfluenciador ? "seuemail@exemplo.com" : "contato@suabarbearia.com"}
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                autoComplete="email"
                disabled={carregando}
                required
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="telefone">Telefone / WhatsApp</Label>
              <InputMascarado
                id="telefone"
                type="tel"
                placeholder="(11) 99999-9999"
                value={telefone}
                mascara={formatarTelefone}
                onChangeValor={setTelefone}
                autoComplete="tel"
                disabled={carregando}
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="senha" obrigatorio>
                Senha
              </Label>
              <Input
                id="senha"
                type="password"
                placeholder="Mínimo 8 caracteres"
                value={senha}
                onChange={(e) => setSenha(e.target.value)}
                autoComplete="new-password"
                disabled={carregando}
                required
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="confirmarSenha" obrigatorio>
                Confirmar Senha
              </Label>
              <Input
                id="confirmarSenha"
                type="password"
                placeholder="Digite a mesma senha"
                value={confirmarSenha}
                onChange={(e) => setConfirmarSenha(e.target.value)}
                autoComplete="new-password"
                disabled={carregando}
                required
              />
            </div>

            <Button
              type="submit"
              variante="principal"
              tamanho="md"
              carregando={carregando}
              className="w-full mt-2 h-auto min-h-[44px] whitespace-normal py-3 leading-tight text-center"
              leftIcon={ehInfluenciador ? <Award className="h-4 w-4" /> : <UserPlus className="h-4 w-4" />}
            >
              {ehInfluenciador ? "Criar Conta de Influenciador" : "Criar Conta e Iniciar Onboarding"}
            </Button>

            <div className="text-center text-sm opacity-80 pt-2 border-t border-neutral-200 dark:border-neutral-800">
              {ehInfluenciador ? "Já possui uma conta? " : "Já possui uma conta de parceiro? "}
              <Link
                to={retornoUrl ? `/entrar?retorno=${encodeURIComponent(retornoUrl)}` : "/entrar"}
                className="font-semibold text-[#B45A2B] hover:underline"
              >
                Fazer login
              </Link>
            </div>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}

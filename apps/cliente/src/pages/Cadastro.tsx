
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
import { formatarTelefone, limparTelefone, traduzirErro, formatarData, urlRedirectAutenticacao } from "@barzzo/utilitarios";
import { criarClienteSupabaseBrowser } from "@barzzo/supabase";
import { obterRascunhoReserva, calcularDestinoAposAuth } from "@barzzo/dominio";
import { KeyRound, LogIn, Sparkles, UserPlus } from "lucide-react";

const URL_WEB_CLIENTE: string =
  (import.meta as unknown as { env?: Record<string, string | undefined> }).env?.VITE_WEB_URL ??
  "https://barzzo-cliente-dev.vercel.app";

export default function PaginaCadastro() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const retornoUrl = searchParams.get("retorno");

  const draft = React.useMemo(() => {
    return typeof window !== "undefined" ? obterRascunhoReserva() : null;
  }, []);

  const [nome, setNome] = React.useState("");
  const [email, setEmail] = React.useState("");
  const [telefone, setTelefone] = React.useState("");
  const [senha, setSenha] = React.useState("");
  const [confirmarSenha, setConfirmarSenha] = React.useState("");
  const [carregando, setCarregando] = React.useState(false);
  const [erro, setErro] = React.useState<string | null>(null);
  const [sucesso, setSucesso] = React.useState<string | null>(null);
  const [cadastroExistente, setCadastroExistente] = React.useState(false);

  const lidarComCadastro = async (e: React.FormEvent) => {
    e.preventDefault();
    setErro(null);
    setSucesso(null);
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
      const destino = calcularDestinoAposAuth(retornoUrl, draft);

      const { data, error } = await supabase.auth.signUp({
        email: email.trim(),
        password: senha,
        options: {
          emailRedirectTo: urlRedirectAutenticacao(destino, URL_WEB_CLIENTE),
          data: {
            nome,
            telefone: telefoneLimpo || null,
          },
        },
      });

      if (error) {
        const mensagemErro = error.message?.toLowerCase() ?? "";
        const emailExistente =
          error.code === "user_already_exists" ||
          mensagemErro.includes("already registered") ||
          mensagemErro.includes("already exists");
        setCadastroExistente(emailExistente);
        setErro(
          emailExistente
            ? "Já existe uma conta com este e-mail. Faça login ou use “Esqueci minha senha” para recuperar o acesso."
            : traduzirErro(error, "Não foi possível criar sua conta. Verifique os dados informados.")
        );
        return;
      }

      // Com proteção contra enumeração do Supabase Auth, conta existente pode
      // retornar sem erro, mas com identities vazio.
      if (data.user && data.user.identities?.length === 0) {
        setCadastroExistente(true);
        setErro("Já existe uma conta com este e-mail. Faça login ou use “Esqueci minha senha” para recuperar o acesso.");
        return;
      }

      if (data.user) {
        if (data.session) {
          setSucesso("Conta criada com sucesso! Redirecionando...");
          setTimeout(() => navigate(destino), 1000);
          return;
        }

        const parametrosLogin = new URLSearchParams({ confirmacao: "pendente", retorno: destino });
        navigate(`/entrar?${parametrosLogin.toString()}`, { state: { email: email.trim() } });
      }
    } catch (err: unknown) {
      setErro("Ocorreu um erro ao criar a conta. Tente novamente.");
    } finally {
      setCarregando(false);
    }
  };

  const urlLogin = retornoUrl ? `/entrar?retorno=${encodeURIComponent(retornoUrl)}` : "/entrar";

  return (
    <div className="flex-1 flex items-center justify-center py-10 px-4">
      <Card camada="primaria" className="w-full max-w-md">
        <CardHeader className="text-center">
          <CardTitle className="text-2xl">Crie sua conta</CardTitle>
          <CardDescription>
            Cadastre-se para agendar cortes e serviços com rapidez no Barzzo.
          </CardDescription>
        </CardHeader>

        <CardContent>
          {draft && (
            <div className="mb-4 p-3.5 rounded-xl border border-[#B45A2B]/20 bg-[#B45A2B]/5 flex items-start gap-3">
              <Sparkles className="h-5 w-5 text-[#B45A2B] shrink-0 mt-0.5" />
              <div className="text-xs">
                <span className="font-bold text-sm block text-[#B45A2B]">
                  Conclua seu agendamento
                </span>
                Crie sua conta para confirmar sua reserva em <strong>{draft.barbearia_nome}</strong> ({draft.servico_nome} em {formatarData(draft.data)} às {draft.horario}).
              </div>
            </div>
          )}

          <form onSubmit={lidarComCadastro} className="flex flex-col gap-4">
            {erro && (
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
                        onClick={() => navigate(urlLogin, { state: { email: email.trim() } })}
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
                </div>
              </Alert>
            )}

            {sucesso && (
              <Alert variante="sucesso">
                <AlertDescription>{sucesso}</AlertDescription>
              </Alert>
            )}

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="nome" obrigatorio>
                Nome Completo
              </Label>
              <Input
                id="nome"
                type="text"
                placeholder="Ex: Carlos Eduardo Silva"
                value={nome}
                onChange={(e) => setNome(e.target.value)}
                autoComplete="name"
                disabled={carregando}
                required
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="email" obrigatorio>
                E-mail
              </Label>
              <Input
                id="email"
                type="email"
                placeholder="seuemail@exemplo.com"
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
                maxLength={15}
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="senha" obrigatorio>
                Senha (mínimo 8 caracteres)
              </Label>
              <Input
                id="senha"
                type="password"
                placeholder="••••••••"
                value={senha}
                onChange={(e) => setSenha(e.target.value)}
                autoComplete="new-password"
                disabled={carregando}
                required
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="confirmarSenha" obrigatorio>
                Confirmação de Senha
              </Label>
              <Input
                id="confirmarSenha"
                type="password"
                placeholder="••••••••"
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
              className="w-full mt-2"
              leftIcon={<UserPlus className="h-4 w-4" />}
            >
              Criar Conta
            </Button>

            <div className="text-center text-sm opacity-80 pt-2">
              Já tem uma conta?{" "}
              <Link to={urlLogin} className="font-semibold text-[#B45A2B] hover:underline">
                Fazer login
              </Link>
            </div>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}

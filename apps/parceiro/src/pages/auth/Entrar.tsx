import * as React from "react";
import { Link, useLocation, useNavigate, useSearchParams } from "react-router-dom";
import {
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Input,
  Label,
  Alert,
  AlertDescription,
} from "@barzzo/ui";
import { esquemaLogin, esquemaRecuperarSenha } from "@barzzo/validacoes";
import { criarClienteSupabaseBrowser } from "@barzzo/supabase";
import { obterMembroAtual } from "../../lib/unidade-atual";
import { traduzirErro, urlRedirectAutenticacao } from "@barzzo/utilitarios";
import { PassosCadastro } from "../../components/PassosCadastro";
import { Store, Award, LogIn, Mail } from "lucide-react";
import { URL_WEB_PARCEIRO } from "../../lib/api";

export default function PaginaEntrarParceiro() {
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams] = useSearchParams();
  const retornoUrl = searchParams.get("retorno");
  const confirmacaoPendente = searchParams.get("confirmacao") === "pendente";
  const estadoCadastro = location.state as { email?: string; ehInfluenciador?: boolean } | null;
  const ehInfluenciador = estadoCadastro?.ehInfluenciador ?? Boolean(retornoUrl?.includes("influenciador"));

  const [email, setEmail] = React.useState(estadoCadastro?.email ?? "");
  const [senha, setSenha] = React.useState("");
  const [carregando, setCarregando] = React.useState(false);
  const [reenviandoConfirmacao, setReenviandoConfirmacao] = React.useState(false);
  const [erro, setErro] = React.useState<string | null>(null);
  const [sucessoReenvio, setSucessoReenvio] = React.useState<string | null>(null);

  const lidarComReenvioConfirmacao = async () => {
    setErro(null);
    setSucessoReenvio(null);

    const emailNormalizado = email.trim();
    const validacaoEmail = esquemaRecuperarSenha.safeParse({ email: emailNormalizado });
    if (!validacaoEmail.success) {
      setErro(validacaoEmail.error.errors[0]?.message || "Informe um e-mail válido para reenviar a confirmação.");
      return;
    }

    try {
      setReenviandoConfirmacao(true);
      const supabase = criarClienteSupabaseBrowser();
      const destino = retornoUrl || "/onboarding";
      const { error } = await supabase.auth.resend({
        type: "signup",
        email: emailNormalizado,
        options: {
          emailRedirectTo: urlRedirectAutenticacao(destino, URL_WEB_PARCEIRO),
        },
      });

      if (error) {
        setErro(traduzirErro(error, "Não foi possível reenviar o link de confirmação. Tente novamente mais tarde."));
        return;
      }

      setSucessoReenvio(
        "Se houver uma confirmação pendente para este e-mail, enviaremos um novo link. Confira também a caixa de spam."
      );
    } catch {
      setErro("Não foi possível reenviar o link de confirmação. Tente novamente mais tarde.");
    } finally {
      setReenviandoConfirmacao(false);
    }
  };

  const lidarComLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setErro(null);
    setSucessoReenvio(null);

    const resultadoValidacao = esquemaLogin.safeParse({ email, senha });
    if (!resultadoValidacao.success) {
      setErro(resultadoValidacao.error.errors[0]?.message || "Dados inválidos");
      return;
    }

    try {
      setCarregando(true);
      const supabase = criarClienteSupabaseBrowser();
      const { data, error } = await supabase.auth.signInWithPassword({
        email,
        password: senha,
      });

      if (error) {
        setErro(traduzirErro(error, "E-mail ou senha incorretos. Por favor, verifique e tente novamente."));
        return;
      }

      if (data.session) {
        if (retornoUrl) {
          navigate(retornoUrl);
          return;
        }

        // Verificar se já possui barbearia vinculada
        const { data: membro } = await obterMembroAtual(supabase, data.session.user.id, "barbearia_id");

        if (membro?.barbearia_id) {
          navigate("/painel");
          return;
        }

        // Sem barbearia: quem já é influenciador do Barzzo vai para o próprio painel.
        const { data: influenciador } = await (supabase.from("influenciadores") as any)
          .select("id")
          .eq("usuario_id", data.session.user.id)
          .is("barbearia_id", null)
          .maybeSingle();

        if (influenciador) {
          navigate("/influenciador/painel");
          return;
        }

        // Se cadastrou como influenciador e ainda não concluiu a criação do cupom
        if (data.session.user.user_metadata?.tipo_cadastro === "influenciador") {
          navigate("/influenciador/cadastro");
          return;
        }

        navigate("/onboarding");
      }
    } catch {
      setErro("Ocorreu um erro ao processar seu login. Tente novamente.");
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
            {ehInfluenciador ? "Portal do Influenciador" : "Barzzo Parceiro"}
          </CardTitle>
          <CardDescription>
            {ehInfluenciador
              ? "Acesse o painel para acompanhar seus cupons, conversões e comissões."
              : "Acesse o painel da sua barbearia para gerenciar agenda, equipe e clientes."}
          </CardDescription>
        </CardHeader>

        <CardContent>
          {confirmacaoPendente && (
            <Alert variante="info" className="mb-4">
              <div className="flex flex-col items-start gap-3">
                <AlertDescription>
                  A confirmação é feita por um link enviado ao seu e-mail, não por código OTP. Informe o mesmo endereço usado no cadastro e solicite outro link se não recebeu o primeiro.
                </AlertDescription>
                <Button
                  type="button"
                  variante="secundario"
                  tamanho="md"
                  className="w-full"
                  carregando={reenviandoConfirmacao}
                  disabled={carregando}
                  leftIcon={<Mail className="h-4 w-4" />}
                  onClick={lidarComReenvioConfirmacao}
                >
                  Reenviar link de confirmação
                </Button>
                {sucessoReenvio && (
                  <p role="status" aria-live="polite" className="text-sm font-medium">
                    {sucessoReenvio}
                  </p>
                )}
              </div>
            </Alert>
          )}

          <form onSubmit={lidarComLogin} className="flex flex-col gap-4">
            {erro && (
              <Alert variante="erro">
                <AlertDescription>{erro}</AlertDescription>
              </Alert>
            )}

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="email" obrigatorio>
                E-mail
              </Label>
              <Input
                id="email"
                type="email"
                placeholder={ehInfluenciador ? "seuemail@exemplo.com" : "seuemail@barbearia.com"}
                value={email}
                onChange={(e) => {
                  setEmail(e.target.value);
                  setSucessoReenvio(null);
                }}
                autoComplete="email"
                disabled={carregando || reenviandoConfirmacao}
                required
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <div className="flex items-center justify-between">
                <Label htmlFor="senha" obrigatorio>
                  Senha
                </Label>
                <Link
                  to="/recuperar-senha"
                  className="text-xs text-[#B45A2B] hover:underline"
                >
                  Esqueceu a senha?
                </Link>
              </div>
              <Input
                id="senha"
                type="password"
                placeholder="••••••••"
                value={senha}
                onChange={(e) => setSenha(e.target.value)}
                autoComplete="current-password"
                disabled={carregando || reenviandoConfirmacao}
                required
              />
            </div>

            <Button
              type="submit"
              variante="principal"
              tamanho="md"
              carregando={carregando}
              disabled={reenviandoConfirmacao}
              className="w-full mt-2"
              leftIcon={<LogIn className="h-4 w-4" />}
            >
              {ehInfluenciador ? "Entrar no Portal do Influenciador" : "Entrar no Painel"}
            </Button>

            <div className="text-center text-sm opacity-80 pt-2 border-t border-neutral-200 dark:border-neutral-800">
              {ehInfluenciador ? "Ainda não tem cadastro como influenciador? " : "Ainda não cadastrou sua barbearia? "}
              <Link
                to={retornoUrl ? `/cadastro?retorno=${encodeURIComponent(retornoUrl)}` : "/cadastro"}
                className="font-semibold text-[#B45A2B] hover:underline"
              >
                Cadastre-se grátis
              </Link>
            </div>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}

import * as React from "react";
import { Link, useLocation } from "react-router-dom";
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
import { esquemaRecuperarSenha } from "@barzzo/validacoes";
import { criarClienteSupabaseBrowser } from "@barzzo/supabase";
import { traduzirErro, urlRedirectAutenticacao } from "@barzzo/utilitarios";
import { URL_WEB_PARCEIRO } from "../../lib/api";
import { Store } from "lucide-react";

export default function PaginaRecuperarSenhaParceiro() {
  const location = useLocation();
  const [email, setEmail] = React.useState(() => (location.state as { email?: string } | null)?.email ?? "");
  const [carregando, setCarregando] = React.useState(false);
  const [erro, setErro] = React.useState<string | null>(null);
  const [sucesso, setSucesso] = React.useState<string | null>(null);

  const lidarComRecuperacao = async (e: React.FormEvent) => {
    e.preventDefault();
    setErro(null);
    setSucesso(null);

    const resultadoValidacao = esquemaRecuperarSenha.safeParse({ email });
    if (!resultadoValidacao.success) {
      setErro(resultadoValidacao.error.errors[0]?.message || "E-mail inválido");
      return;
    }

    try {
      setCarregando(true);
      const supabase = criarClienteSupabaseBrowser();

      const { error } = await supabase.auth.resetPasswordForEmail(email, {
        redirectTo: urlRedirectAutenticacao("/redefinir-senha", URL_WEB_PARCEIRO),
      });

      if (error) {
        setErro(traduzirErro(error, "Não foi possível solicitar a recuperação de senha. Tente novamente mais tarde."));
        return;
      }

      setSucesso(
        "Se o e-mail estiver cadastrado, enviamos as instruções para recuperação de acesso."
      );
    } catch {
      setErro("Ocorreu um erro ao processar sua solicitação.");
    } finally {
      setCarregando(false);
    }
  };

  return (
    <div className="flex-1 flex items-center justify-center py-10 px-4">
      <Card camada="primaria" className="w-full max-w-md">
        <CardHeader className="text-center">
          <div className="flex justify-center mb-2">
            <Store className="h-10 w-10 text-[#B45A2B]" />
          </div>
          <CardTitle className="text-2xl font-bold">Recuperação de Senha</CardTitle>
          <CardDescription>
            Informe seu e-mail cadastrado no Barzzo Parceiro para receber o link de recuperação.
          </CardDescription>
        </CardHeader>

        <CardContent>
          <form onSubmit={lidarComRecuperacao} className="flex flex-col gap-4">
            {erro && (
              <Alert variante="erro">
                <AlertDescription>{erro}</AlertDescription>
              </Alert>
            )}

            {sucesso && (
              <Alert variante="sucesso">
                <AlertDescription>{sucesso}</AlertDescription>
              </Alert>
            )}

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="email" obrigatorio>
                E-mail
              </Label>
              <Input
                id="email"
                type="email"
                placeholder="seuemail@barbearia.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                autoComplete="email"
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
            >
              Enviar link de recuperação
            </Button>

            <div className="text-center text-sm opacity-80 pt-2 border-t border-neutral-200 dark:border-neutral-800">
              Lembrou sua senha?{" "}
              <Link
                to="/entrar"
                className="font-semibold text-[#B45A2B] hover:underline"
              >
                Voltar para o login
              </Link>
            </div>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}

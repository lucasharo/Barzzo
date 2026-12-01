import * as React from "react";
import { Button, Input } from "@barzzo/ui";
import { ArrowLeft, Lock } from "lucide-react";
import { carregarMercadoPagoSdk, type CampoSeguroMercadoPago } from "../lib/mercado-pago-sdk";

type Props = {
  idPrefix: string;
  cardId: string;
  initialEmail?: string;
  loading: boolean;
  submitLabel: string;
  onToken: (token: string, payerEmail: string) => Promise<void>;
  onCancel: () => void;
};

export function MercadoPagoCartaoSalvoForm({
  idPrefix,
  cardId,
  initialEmail = "",
  loading,
  submitLabel,
  onToken,
  onCancel,
}: Props) {
  const [erro, setErro] = React.useState<string | null>(null);
  const [campoPronto, setCampoPronto] = React.useState(false);
  const [email, setEmail] = React.useState(initialEmail);
  const emailRef = React.useRef(email);
  const onTokenRef = React.useRef(onToken);
  React.useEffect(() => { onTokenRef.current = onToken; }, [onToken]);
  React.useEffect(() => { emailRef.current = email; }, [email]);

  const formId = `${idPrefix}-form`;
  const securityCodeId = `${idPrefix}-security-code`;
  const securityCodeLabelId = `${idPrefix}-security-code-label`;
  const emailId = `${idPrefix}-email`;

  React.useEffect(() => {
    let cancelado = false;
    let securityCodeElement: CampoSeguroMercadoPago | null = null;

    const montar = async () => {
      const publicKey = (import.meta as ImportMeta & { env: { VITE_MP_PUBLIC_KEY?: string } }).env.VITE_MP_PUBLIC_KEY;
      if (!publicKey) {
        setErro("A configuração segura de pagamentos não está disponível.");
        return;
      }

      await carregarMercadoPagoSdk();
      if (cancelado || !window.MercadoPago) return;

      const mp = new window.MercadoPago(publicKey, { locale: "pt-BR" });
      securityCodeElement = mp.fields.create("securityCode", { placeholder: "CVV" });
      securityCodeElement.mount(securityCodeId);
      if (!cancelado) {
        setErro(null);
        setCampoPronto(true);
      }

      const form = document.getElementById(formId);
      const enviar = async (event: Event) => {
        event.preventDefault();
        setErro(null);
        const emailNormalizado = emailRef.current.trim();
        if (!emailNormalizado) {
          setErro("Informe o e-mail do titular.");
          return;
        }
        try {
          const token = await mp.fields.createCardToken({ cardId });
          if (!token?.id) throw new Error("O Mercado Pago não gerou o token do cartão.");
          await onTokenRef.current(token.id, emailNormalizado);
        } catch {
          setErro("Não foi possível validar o código de segurança. Confira o CVV e tente novamente.");
        }
      };
      form?.addEventListener("submit", enviar);
      return () => form?.removeEventListener("submit", enviar);
    };

    let removerSubmit: (() => void) | undefined;
    void montar().then((remover) => { removerSubmit = remover; }).catch(() => {
      if (!cancelado) setErro("Não foi possível carregar os campos seguros do Mercado Pago.");
    });
    return () => {
      cancelado = true;
      removerSubmit?.();
      securityCodeElement?.unmount?.();
    };
  }, [cardId, formId, securityCodeId]);

  return (
    <form id={formId} className="flex flex-col gap-4" onSubmit={(event) => event.preventDefault()}>
      {erro && <p role="alert" className="rounded-lg border border-red-500/40 bg-red-500/10 p-3 text-sm text-red-700">{erro}</p>}
      {!erro && !campoPronto && <p role="status" aria-live="polite" className="text-xs opacity-75">Preparando os campos seguros do Mercado Pago…</p>}
      <div>
        <label htmlFor={emailId} className="mb-1 block text-sm font-bold">E-mail do titular</label>
        <Input
          id={emailId}
          type="email"
          autoComplete="email"
          required
          value={email}
          onChange={(event) => setEmail(event.target.value)}
        />
        <p className="mt-1 text-xs opacity-75">Em DEV, use o e-mail do comprador de teste do Mercado Pago.</p>
      </div>
      <div role="group" aria-labelledby={securityCodeLabelId}>
        <span id={securityCodeLabelId} className="mb-1 block text-sm font-bold">Código de segurança</span>
        <div
          id={securityCodeId}
          className="h-12 w-full overflow-hidden rounded-md border border-input bg-background px-3 py-2 text-sm"
          data-mp-secure-field="securityCode"
        />
      </div>
      <div className="flex items-center gap-2 rounded-lg bg-muted p-3 text-sm opacity-80">
        <Lock className="h-4 w-4 shrink-0" aria-hidden="true" />
        <span>O código de segurança é enviado diretamente ao Mercado Pago.</span>
      </div>
      <div className="flex flex-col gap-2 border-t pt-3 sm:flex-row sm:justify-end">
        <Button type="button" variante="fantasma" leftIcon={<ArrowLeft className="h-4 w-4" aria-hidden="true" />} onClick={onCancel} disabled={loading} className="w-full sm:w-auto">
          Voltar
        </Button>
        <Button type="submit" variante="principal" leftIcon={<Lock className="h-4 w-4" aria-hidden="true" />} carregando={loading} disabled={loading || !campoPronto} className="w-full sm:w-auto">
          {submitLabel}
        </Button>
      </div>
    </form>
  );
}

import * as React from "react";
import { Button, Input } from "@barzzo/ui";
import { CreditCard, Lock } from "lucide-react";

declare global {
  interface Window {
    MercadoPago?: new (publicKey: string, options: { locale: string }) => {
      cardForm: (options: Record<string, unknown>) => { getCardFormData: () => Record<string, string>; unmount?: () => void };
    };
  }
}

type Props = {
  idPrefix: string;
  amount: number;
  loading: boolean;
  submitLabel: string;
  onToken: (token: string, paymentMethodId: string, cardholderEmail: string) => Promise<void>;
  onCancel: () => void;
};

const SDK_URL = "https://sdk.mercadopago.com/js/v2";

export function MercadoPagoCardForm({ idPrefix, amount, loading, submitLabel, onToken, onCancel }: Props) {
  const [erro, setErro] = React.useState<string | null>(null);
  const [camposProntos, setCamposProntos] = React.useState(false);
  const onTokenRef = React.useRef(onToken);
  React.useEffect(() => { onTokenRef.current = onToken; }, [onToken]);
  const formId = `${idPrefix}-form`;
  const id = (name: string) => `${idPrefix}-${name}`;

  React.useEffect(() => {
    let cancelado = false;
    let cardForm: { unmount?: () => void } | null = null;

    const montar = async () => {
      const publicKey = (import.meta as ImportMeta & { env: { VITE_MP_PUBLIC_KEY?: string } }).env.VITE_MP_PUBLIC_KEY;
      if (!publicKey) {
        setErro("A configuração segura de pagamentos não está disponível.");
        return;
      }
      if (!window.MercadoPago) {
        await new Promise<void>((resolve, reject) => {
          const existente = document.querySelector<HTMLScriptElement>(`script[src="${SDK_URL}"]`);
          if (existente) {
            if (window.MercadoPago) return resolve();
            existente.addEventListener("load", () => resolve(), { once: true });
            existente.addEventListener("error", () => reject(new Error("Não foi possível carregar o formulário seguro.")), { once: true });
            return;
          }
          const script = document.createElement("script");
          script.src = SDK_URL;
          script.async = true;
          script.onload = () => resolve();
          script.onerror = () => reject(new Error("Não foi possível carregar o formulário seguro."));
          document.head.appendChild(script);
        });
      }
      if (cancelado || !window.MercadoPago) return;

      const mp = new window.MercadoPago(publicKey, { locale: "pt-BR" });
      cardForm = mp.cardForm({
        amount: String(Math.max(amount, 0.01)),
        form: {
          id: formId,
          cardholderName: { id: id("cardholder-name"), placeholder: "Nome como está no cartão" },
          cardholderEmail: { id: id("cardholder-email"), placeholder: "E-mail" },
          cardNumber: { id: id("card-number"), placeholder: "Número do cartão" },
          expirationDate: { id: id("expiration-date"), placeholder: "MM/AA" },
          securityCode: { id: id("security-code"), placeholder: "CVV" },
          installments: { id: id("installments") },
          identificationType: { id: id("identification-type") },
          identificationNumber: { id: id("identification-number"), placeholder: "CPF" },
          issuer: { id: id("issuer") },
        },
        iframe: true,
        callbacks: {
          onFormMounted: (error: Error | undefined) => {
            if (cancelado) return;
            if (error) {
              setCamposProntos(false);
              setErro("Não foi possível iniciar os campos seguros do cartão. Recarregue a tela e tente novamente.");
              return;
            }
            setErro(null);
            setCamposProntos(true);
          },
          onSubmit: async (event: Event) => {
            event.preventDefault();
            setErro(null);
            const data = (cardForm as { getCardFormData: () => Record<string, string> }).getCardFormData();
            if (!data.token) {
              setErro("Confira os dados do cartão e tente novamente.");
              return;
            }
            try {
              await onTokenRef.current(data.token, data.paymentMethodId || "", data.cardholderEmail || "");
            } catch (error) {
              setErro(error instanceof Error ? error.message : "Não foi possível processar o cartão.");
            }
          },
          onError: () => {
            if (!cancelado) setErro("Confira os dados do cartão e tente novamente.");
          },
        },
      }) as typeof cardForm;
    };

    void montar().catch(() => {
      if (!cancelado) setErro("Não foi possível carregar o formulário seguro do Mercado Pago.");
    });
    return () => {
      cancelado = true;
      cardForm?.unmount?.();
    };
  }, [amount, formId, idPrefix]);

  return (
    <form id={formId} data-mp-subscriptions-page="without-plan-authorized" className="flex flex-col gap-4" onSubmit={(event) => event.preventDefault()}>
      {erro && <p role="alert" className="rounded-lg border border-red-500/40 bg-red-500/10 p-3 text-sm text-red-700">{erro}</p>}
      {!erro && !camposProntos && <p role="status" aria-live="polite" className="text-xs opacity-75">Preparando os campos seguros do Mercado Pago…</p>}
      <div>
        <label htmlFor={id("cardholder-name")} className="mb-1 block text-xs font-bold">Nome impresso no cartão</label>
        <Input id={id("cardholder-name")} autoComplete="cc-name" required />
      </div>
      <div>
        <div role="group" aria-labelledby={id("card-number-label")}>
          <span id={id("card-number-label")} className="mb-1 block text-xs font-bold">Número do cartão</span>
        <div id={id("card-number")} className="h-12 w-full overflow-hidden rounded-md border border-input bg-background px-3 py-2 text-sm" data-mp-secure-field="cardNumber" />
        </div>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div role="group" aria-labelledby={id("expiration-label")}>
          <span id={id("expiration-label")} className="mb-1 block text-xs font-bold">Validade</span>
          <div id={id("expiration-date")} className="h-12 w-full overflow-hidden rounded-md border border-input bg-background px-3 py-2 text-sm" data-mp-secure-field="expirationDate" />
        </div>
        <div role="group" aria-labelledby={id("security-label")}>
          <span id={id("security-label")} className="mb-1 block text-xs font-bold">Código de segurança</span>
          <div id={id("security-code")} className="h-12 w-full overflow-hidden rounded-md border border-input bg-background px-3 py-2 text-sm" data-mp-secure-field="securityCode" />
        </div>
      </div>
      <div>
        <label htmlFor={id("cardholder-email")} className="mb-1 block text-xs font-bold">E-mail do titular</label>
        <Input id={id("cardholder-email")} type="email" autoComplete="email" required />
        <p className="mt-1 text-xs text-muted-foreground">Em DEV, informe o e-mail do usuário comprador de teste do Mercado Pago.</p>
      </div>
      <div>
        <label htmlFor={id("identification-number")} className="mb-1 block text-xs font-bold">CPF do titular</label>
        <Input id={id("identification-number")} inputMode="numeric" autoComplete="off" required />
      </div>
      <select id={id("issuer")} data-mp-sdk-required-field="issuer" hidden aria-hidden="true" tabIndex={-1} />
      <select id={id("installments")} data-mp-sdk-required-field="installments" hidden aria-hidden="true" tabIndex={-1} />
      <select id={id("identification-type")} data-mp-sdk-required-field="identificationType" hidden aria-hidden="true" tabIndex={-1} defaultValue="CPF">
        <option value="CPF">CPF</option>
      </select>
      <div className="flex items-center gap-2 rounded-lg bg-muted p-2.5 text-xs opacity-75">
        <Lock className="h-4 w-4 shrink-0" aria-hidden="true" />
        <span>Os dados do cartão são enviados diretamente ao Mercado Pago.</span>
      </div>
      <div className="flex items-center justify-end gap-2 border-t pt-3">
        <Button type="button" variante="fantasma" leftIcon={<CreditCard className="h-4 w-4" aria-hidden="true" />} onClick={onCancel} disabled={loading}>Cancelar</Button>
        <Button type="submit" data-mp-subscription-cta="without-plan-authorized" variante="principal" leftIcon={<Lock className="h-4 w-4" aria-hidden="true" />} carregando={loading} disabled={loading || !camposProntos}>{submitLabel}</Button>
      </div>
    </form>
  );
}

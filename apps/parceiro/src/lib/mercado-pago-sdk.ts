export type CampoSeguroMercadoPago = {
  mount: (alvo: string) => unknown;
  unmount?: () => void;
};

export type InstanciaMercadoPago = {
  cardForm: (options: Record<string, unknown>) => {
    getCardFormData: () => Record<string, string>;
    unmount?: () => void;
  };
  fields: {
    create: (tipo: "securityCode", opcoes: { placeholder: string }) => CampoSeguroMercadoPago;
    createCardToken: (opcoes: { cardId: string }) => Promise<{ id: string }>;
  };
};

declare global {
  interface Window {
    MercadoPago?: new (publicKey: string, options: { locale: string }) => InstanciaMercadoPago;
  }
}

const SDK_URL = "https://sdk.mercadopago.com/js/v2";

export async function carregarMercadoPagoSdk() {
  if (window.MercadoPago) return;
  await new Promise<void>((resolve, reject) => {
    const existente = document.querySelector<HTMLScriptElement>(`script[src="${SDK_URL}"]`);
    if (existente) {
      existente.addEventListener("load", () => resolve(), { once: true });
      existente.addEventListener("error", () => reject(new Error("Falha ao carregar campos seguros.")), { once: true });
      return;
    }
    const script = document.createElement("script");
    script.src = SDK_URL;
    script.async = true;
    script.onload = () => resolve();
    script.onerror = () => reject(new Error("Falha ao carregar campos seguros."));
    document.head.appendChild(script);
  });
}

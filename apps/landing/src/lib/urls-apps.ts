/**
 * Endereços dos outros apps do Barzzo, por ambiente:
 * localhost -> localhost; dev (Vercel) -> dev; produção (barzzo.io) -> produção.
 *
 * `NEXT_PUBLIC_URL_CLIENTE` e `NEXT_PUBLIC_URL_PARCEIRO` têm prioridade quando definidas.
 */
export type AppBarzzo = "cliente" | "parceiro";

const URLS_PRODUCAO: Record<AppBarzzo, string> = {
  cliente: "https://cliente.barzzo.io",
  parceiro: "https://parceiro.barzzo.io",
};

const URLS_DESENVOLVIMENTO: Record<AppBarzzo, string> = {
  cliente: "https://barzzo-cliente-dev.vercel.app",
  parceiro: "https://barzzo-parceiro-dev.vercel.app",
};

const PORTAS_LOCAIS: Record<AppBarzzo, number> = {
  cliente: 3001,
  parceiro: 3002,
};

function urlConfigurada(app: AppBarzzo): string | undefined {
  // Acesso literal: o Next só embute variáveis NEXT_PUBLIC_* citadas por nome.
  const valor =
    app === "cliente"
      ? process.env.NEXT_PUBLIC_URL_CLIENTE
      : process.env.NEXT_PUBLIC_URL_PARCEIRO;
  return valor?.trim() ? valor.trim().replace(/\/+$/, "") : undefined;
}

function ehLocal(hostname: string) {
  return hostname === "localhost" || hostname === "127.0.0.1" || hostname === "::1";
}

function ehProducao(hostname: string) {
  return hostname === "barzzo.io" || hostname.endsWith(".barzzo.io");
}

/**
 * Download direto do APK Android. Cada ambiente usa o seu instalador:
 * localhost e dev usam o bucket DEV; produção só tem link quando `NEXT_PUBLIC_URL_DOWNLOAD_*`
 * for configurada (ainda não existe APK de produção). Sem instalador, devolve `undefined`.
 * Ao publicar uma versão nova de DEV, atualize `VERSAO_APK_DEV`.
 */
const VERSAO_APK_DEV = "0.1.4";
const BUCKET_DEV =
  "https://gdgeokfwkbusemayqucb.supabase.co/storage/v1/object/public/downloads-dev";

function downloadConfigurado(app: AppBarzzo): string | undefined {
  const valor =
    app === "cliente"
      ? process.env.NEXT_PUBLIC_URL_DOWNLOAD_CLIENTE
      : process.env.NEXT_PUBLIC_URL_DOWNLOAD_PARCEIRO;
  return valor?.trim() ? valor.trim() : undefined;
}

export function resolverUrlDownloadAndroid(app: AppBarzzo, hostname?: string): string | undefined {
  const configurada = downloadConfigurado(app);
  if (configurada) return configurada;

  if (!hostname) return undefined;
  const host = hostname.toLowerCase();
  if (ehProducao(host)) return undefined;
  return `${BUCKET_DEV}/${app}/barzzo-${app}-dev-${VERSAO_APK_DEV}.apk`;
}

/**
 * Resolve o endereço do app. Sem `hostname` (renderização no servidor) devolve o da produção,
 * que é o que os buscadores veem; no navegador o `LinkApp` ajusta para o ambiente atual.
 */
export function resolverUrlApp(
  app: AppBarzzo,
  hostname?: string,
  protocolo: string = "http:"
): string {
  const configurada = urlConfigurada(app);
  if (configurada) return configurada;

  if (!hostname) return URLS_PRODUCAO[app];

  const host = hostname.toLowerCase();
  if (ehLocal(host)) return `${protocolo}//${host}:${PORTAS_LOCAIS[app]}`;
  if (ehProducao(host)) return URLS_PRODUCAO[app];
  return URLS_DESENVOLVIMENTO[app];
}

"use client";

import * as React from "react";
import { resolverUrlApp, type AppBarzzo } from "../lib/urls-apps";

interface LinkAppProps extends Omit<React.AnchorHTMLAttributes<HTMLAnchorElement>, "href"> {
  app: AppBarzzo;
  /** Caminho dentro do app, começando com "/". */
  caminho?: string;
}

/**
 * Link para outro app do Barzzo que acompanha o ambiente: localhost vai para localhost,
 * dev para dev e produção para produção. No servidor sai com o endereço de produção
 * (o que os buscadores veem) e, no navegador, passa para o do ambiente atual.
 */
export function LinkApp({ app, caminho = "", children, ...resto }: LinkAppProps) {
  const [href, setHref] = React.useState(() => `${resolverUrlApp(app)}${caminho}`);

  React.useEffect(() => {
    setHref(
      `${resolverUrlApp(app, window.location.hostname, window.location.protocol)}${caminho}`
    );
  }, [app, caminho]);

  return (
    <a href={href} {...resto}>
      {children}
    </a>
  );
}

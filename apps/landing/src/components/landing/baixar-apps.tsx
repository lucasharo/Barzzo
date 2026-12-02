"use client";

import * as React from "react";
import Image from "next/image";
import { Scissors, Store } from "lucide-react";
import { resolverUrlDownloadAndroid, type AppBarzzo } from "../../lib/urls-apps";

const APPS: { app: AppBarzzo; nome: string; texto: string; Icone: typeof Scissors }[] = [
  {
    app: "cliente",
    nome: "Barzzo Cliente",
    texto: "Busque barbearias, veja horários livres e agende em segundos. Acompanhe seus agendamentos e receba lembretes.",
    Icone: Scissors,
  },
  {
    app: "parceiro",
    nome: "Barzzo Parceiro",
    texto: "Gerencie agenda, equipe, clientes e relatórios da sua barbearia de onde estiver, com avisos de novos agendamentos.",
    Icone: Store,
  },
];

export function BaixarApps() {
  // No servidor (e em produção, enquanto não houver APK de produção) o Android sai desabilitado;
  // no navegador, cada ambiente recebe o instalador do seu próprio ambiente.
  const [host, setHost] = React.useState<string | undefined>(undefined);
  React.useEffect(() => setHost(window.location.hostname), []);

  return (
    <section id="baixar-app">
      <div className="wrap">
        <div className="cabeca-secao rev">
          <span className="eyebrow">Baixe o app</span>
          <h2>
            O Barzzo no seu <span className="destaque">celular</span>
          </h2>
          <p>Escolha o app para o seu perfil. A versão para iPhone está a caminho.</p>
        </div>

        <div className="apps-grade">
          {APPS.map(({ app, nome, texto, Icone }) => {
            const urlAndroid = resolverUrlDownloadAndroid(app, host);
            return (
              <div key={app} className="app-card rev">
                <div className="icone">
                  <Icone />
                </div>
                <h3>{nome}</h3>
                <p>{texto}</p>
                <div className="lojas">
                  {urlAndroid ? (
                    <a className="loja-selo" href={urlAndroid} download aria-label={`Baixar ${nome} para Android`}>
                      <Image
                        className="selo-google"
                        src="/imagens/selo-google-play.png"
                        alt="Disponível no Google Play"
                        width={646}
                        height={250}
                      />
                    </a>
                  ) : (
                    <span className="loja-selo desabilitado" aria-disabled="true" role="img" aria-label="Android, em breve">
                      <Image
                        className="selo-google"
                        src="/imagens/selo-google-play.png"
                        alt=""
                        width={646}
                        height={250}
                      />
                      <em>Em breve</em>
                    </span>
                  )}
                  <span className="loja-selo desabilitado" aria-disabled="true" role="img" aria-label="App Store, em breve">
                    <Image
                      className="selo-apple"
                      src="/imagens/selo-app-store.svg"
                      alt=""
                      width={120}
                      height={40}
                      unoptimized
                    />
                    <em>Em breve</em>
                  </span>
                </div>
              </div>
            );
          })}
        </div>

        <p className="nota">
          No Android, o download é um instalador direto (APK): ao abrir, permita a instalação de apps
          fora da loja quando o aparelho pedir.
        </p>
      </div>
    </section>
  );
}

import Image from "next/image";
import Link from "next/link";
import { ThemeToggle } from "@barzzo/ui";
import { LinkApp } from "../link-app";

const LINKS = [
  { href: "#como-funciona", rotulo: "Como funciona" },
  { href: "#para-clientes", rotulo: "Para clientes" },
  { href: "#para-barbearias", rotulo: "Para barbearias" },
  { href: "#planos", rotulo: "Planos" },
  { href: "#influenciadores", rotulo: "Influenciadores" },
  { href: "#baixar-app", rotulo: "Baixar app" },
  { href: "#duvidas", rotulo: "Dúvidas" },
];

export function Cabecalho() {
  return (
    <header className="cabecalho">
      <div className="wrap nav">
        <Link href="/" aria-label="Barzzo, página inicial">
          <Image
            className="logo-claro"
            src="/marca/barzzo-logo-claro.webp"
            alt="Barzzo"
            width={116}
            height={35}
            priority
          />
          <Image
            className="logo-escuro"
            src="/marca/barzzo-logo-escuro.webp"
            alt=""
            aria-hidden="true"
            width={116}
            height={35}
            priority
          />
        </Link>

        <nav className="links" aria-label="Seções da página">
          {LINKS.map((l) => (
            <a key={l.href} href={l.href}>
              {l.rotulo}
            </a>
          ))}
        </nav>

        <div className="acoes">
          <span className="tema-wrap">
            <ThemeToggle />
          </span>
          <LinkApp
            app="parceiro"
            target="_blank"
            rel="noopener noreferrer"
            className="btn btn-contorno"
            style={{ padding: "11px 20px", fontSize: 15 }}
          >
            Para barbearias
          </LinkApp>
          <LinkApp
            app="cliente"
            target="_blank"
            rel="noopener noreferrer"
            className="btn btn-principal"
            style={{ padding: "11px 20px", fontSize: 15 }}
          >
            Abrir app
          </LinkApp>
        </div>
      </div>
    </header>
  );
}

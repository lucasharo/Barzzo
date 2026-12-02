import Image from "next/image";
import { LinkApp } from "../link-app";

export function Rodape() {
  return (
    <footer>
      <div className="wrap">
        <div className="rodape">
          <div>
            <Image
              className="logo-claro"
              src="/marca/barzzo-logo-claro.webp"
              alt="Barzzo"
              width={116}
              height={35}
            />
            <Image
              className="logo-escuro"
              src="/marca/barzzo-logo-escuro.webp"
              alt=""
              aria-hidden="true"
              width={116}
              height={35}
            />
            <p>
              Marketplace e gestão para barbearias. Agende com facilidade e
              gerencie com confiança.
            </p>
          </div>
          <div>
            <h6>Clientes</h6>
            <a href="#como-funciona">Como funciona</a>
            <LinkApp app="cliente" target="_blank" rel="noopener noreferrer">
              Abrir app
            </LinkApp>
            <a href="#baixar-app">Baixar app</a>
            <a href="#duvidas">Dúvidas</a>
          </div>
          <div>
            <h6>Barbearias</h6>
            <a href="#para-barbearias">Recursos</a>
            <a href="#planos">Planos</a>
            <LinkApp app="parceiro" target="_blank" rel="noopener noreferrer">
              Seja parceiro
            </LinkApp>
          </div>
          <div>
            <h6>Barzzo</h6>
            <LinkApp
              app="parceiro"
              caminho="/influenciador/cadastro"
              target="_blank"
              rel="noopener noreferrer"
            >
              Influenciadores
            </LinkApp>
          </div>
        </div>
        <div className="copy">
          <span>© {new Date().getFullYear()} Barzzo. Todos os direitos reservados.</span>
          <span>Feito para quem vive de barbearia.</span>
        </div>
      </div>
    </footer>
  );
}

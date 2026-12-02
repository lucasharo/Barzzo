import Image from "next/image";
import { Check, MapPin, Scissors, Star } from "lucide-react";
import { BuscaHero } from "./busca-hero";

export function Hero() {
  return (
    <>
      <section className="hero">
        <div className="wrap hero-grade">
          <div className="hero-texto">
            <span className="eyebrow">
              <Scissors width={14} height={14} aria-hidden="true" /> Agendamento online de barbearias
            </span>
            <h1>
              Encontre e agende a <span className="destaque">melhor barbearia</span> da sua cidade.
            </h1>
            <p className="lead">
              Veja serviços, profissionais e horários livres em tempo real. Monte sua reserva sem
              criar conta e confirme em segundos, sem ligação e sem espera.
            </p>
            <BuscaHero />
            <div className="garantias">
              <span>
                <Check aria-hidden="true" /> Grátis para o cliente
              </span>
              <span>
                <Check aria-hidden="true" /> Login só na hora de confirmar
              </span>
              <span>
                <Check aria-hidden="true" /> Avaliações de clientes reais
              </span>
            </div>
          </div>

          <div className="palco" aria-hidden="true">
            <div className="celular a">
              <div className="tela">
                <div className="notch" />
                <div className="capa">
                  <Image
                    src="/imagens/capa-barbearia-hd.webp"
                    alt=""
                    fill
                    sizes="268px"
                    priority
                    style={{ objectFit: "cover" }}
                  />
                </div>
                <div className="tela-corpo">
                  <h4>Barbearia Dom Barzzo</h4>
                  <div className="mini">
                    <span className="estrelas">★★★★★</span> 4,9 · 128 avaliações
                  </div>
                  <div className="mini">
                    <MapPin width={12} height={12} style={{ color: "var(--primaria)" }} /> Moema, São Paulo · 1,2 km
                  </div>
                  <div className="servico">
                    <div>
                      <b>Corte masculino</b>
                      <small>40 min</small>
                    </div>
                    <span className="preco">R$ 45</span>
                  </div>
                  <div className="servico">
                    <div>
                      <b>Barba completa</b>
                      <small>30 min</small>
                    </div>
                    <span className="preco">R$ 35</span>
                  </div>
                  <div className="servico">
                    <div>
                      <b>Corte + Barba</b>
                      <small>1h 10min</small>
                    </div>
                    <span className="preco">R$ 70</span>
                  </div>
                </div>
                <div className="tela-btn" style={{ position: "absolute", left: 0, right: 0, bottom: 0 }}>
                  Agendar
                </div>
              </div>
            </div>

            <div className="celular b">
              <div className="tela coluna">
                <div className="notch" />
                <div style={{ padding: "46px 16px 8px" }}>
                  <h4 style={{ fontSize: 16 }}>Escolha o horário</h4>
                  <div className="mini" style={{ marginTop: 4 }}>
                    Corte + Barba · com Rafael
                  </div>
                </div>
                <div className="tela-corpo" style={{ paddingTop: 6 }}>
                  <div className="dias">
                    <div className="dia">
                      Seg<b>09</b>
                    </div>
                    <div className="dia ativo">
                      Ter<b>10</b>
                    </div>
                    <div className="dia">
                      Qua<b>11</b>
                    </div>
                    <div className="dia">
                      Qui<b>12</b>
                    </div>
                  </div>
                  <div className="horas" style={{ marginTop: 6 }}>
                    <div className="hora off">09:00</div>
                    <div className="hora">10:30</div>
                    <div className="hora">11:15</div>
                    <div className="hora ativo">14:00</div>
                    <div className="hora">15:30</div>
                    <div className="hora off">16:15</div>
                    <div className="hora">17:00</div>
                    <div className="hora">18:30</div>
                    <div className="hora">19:15</div>
                  </div>
                  <div className="servico" style={{ marginTop: 8 }}>
                    <div>
                      <b>Resumo</b>
                      <small>Ter, 10 · 14:00</small>
                    </div>
                    <span className="preco">R$ 70</span>
                  </div>
                </div>
                <div className="tela-btn">Confirmar agendamento</div>
              </div>
            </div>

            <div className="flutua f1">
              <div className="ico">
                <Check />
              </div>
              <div>
                <b>Agendamento confirmado</b>
                <small>Terça, 14:00 · Barbearia Dom Barzzo</small>
              </div>
            </div>
            <div className="flutua f2">
              <div
                className="ico"
                style={{
                  background: "color-mix(in srgb, var(--alerta) 18%, transparent)",
                  color: "var(--alerta)",
                }}
              >
                <Star />
              </div>
              <div>
                <b>Avalie seu atendimento</b>
                <small>Conte como foi</small>
              </div>
            </div>
          </div>
        </div>
      </section>

      <section className="faixa" style={{ paddingBottom: 30 }}>
        <div className="wrap">
          <div className="faixa-grade rev">
            <div className="faixa-item">
              <b>30 dias</b>
              <span>de teste grátis para barbearias</span>
            </div>
            <div className="faixa-item">
              <b>R$ 0</b>
              <span>para o cliente reservar</span>
            </div>
            <div className="faixa-item">
              <b>4 em 1</b>
              <span>agenda, equipe, vendas e marketing</span>
            </div>
            <div className="faixa-item">
              <b>24 h</b>
              <span>de reserva online, todos os dias</span>
            </div>
          </div>
        </div>
      </section>
    </>
  );
}

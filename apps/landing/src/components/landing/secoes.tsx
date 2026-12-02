import Image from "next/image";
import {
  ArrowRight,
  Bell,
  CalendarDays,
  Check,
  Heart,
  Image as ImageIcon,
  LineChart,
  Megaphone,
  Network,
  Scissors,
  Search,
  ShieldCheck,
  ShoppingBag,
  Star,
  Ticket,
  User,
  Users,
} from "lucide-react";
import { LinkApp } from "../link-app";

// Três fotos diferentes para o mosaico da galeria (a quarta célula é o contador "+12").
const FOTOS_GALERIA = [
  "/imagens/galeria-1.webp",
  "/imagens/galeria-2.webp",
  "/imagens/galeria-3.webp",
];

export function ComoFunciona() {
  const passos = [
    { Icone: Search, titulo: "Busque", texto: "Encontre barbearias por nome, serviço ou localização e veja as mais próximas de você." },
    { Icone: Scissors, titulo: "Escolha o serviço", texto: "Compare preços e duração, escolha seu profissional ou deixe o Barzzo indicar qualquer um disponível." },
    { Icone: CalendarDays, titulo: "Veja os horários", texto: "Só aparecem horários realmente livres, já considerando a duração do que você escolheu." },
    { Icone: Check, titulo: "Confirme", texto: "Entre ou crie sua conta só agora, no final. Antes disso, é tudo livre para explorar." },
  ];
  return (
    <section id="como-funciona">
      <div className="wrap">
        <div className="cabeca-secao rev">
          <span className="eyebrow">Como funciona</span>
          <h2>
            Da busca ao corte em <span className="destaque">quatro passos</span>
          </h2>
          <p>Sem ligar, sem esperar resposta no WhatsApp. Você vê tudo e decide.</p>
        </div>
        <div className="passos">
          {passos.map(({ Icone, titulo, texto }) => (
            <div key={titulo} className="passo rev">
              <div className="icone">
                <Icone />
              </div>
              <h3>{titulo}</h3>
              <p>{texto}</p>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

export function ParaClientes() {
  const itens = [
    { Icone: ImageIcon, titulo: "Galeria e perfil completo", texto: "Veja o trabalho, o ambiente, os produtos vendidos e a localização." },
    { Icone: Star, titulo: "Avaliações de quem já atendeu", texto: "Só avalia quem realmente foi atendido, então a nota é confiável." },
    { Icone: Heart, titulo: "Favoritos e histórico", texto: "Guarde suas barbearias e refaça um agendamento em poucos toques." },
    { Icone: Bell, titulo: "Lembretes no app", texto: "Acompanhe seus agendamentos e receba aviso antes do horário." },
  ];
  return (
    <section id="para-clientes" className="alt">
      <div className="wrap duas">
        <div className="rev">
          <span className="eyebrow">Para clientes</span>
          <h2 style={{ margin: "18px 0 16px" }}>
            Tudo o que você precisa para <span className="destaque">escolher bem</span>
          </h2>
          <p className="lead">
            Conheça a barbearia antes de ir: fotos, serviços, equipe e a opinião de quem já foi.
          </p>
          <ul className="lista">
            {itens.map(({ Icone, titulo, texto }) => (
              <li key={titulo}>
                <div className="icone">
                  <Icone />
                </div>
                <div>
                  <b>{titulo}</b>
                  <span>{texto}</span>
                </div>
              </li>
            ))}
          </ul>
          <LinkApp
            app="cliente"
            className="btn btn-principal"
            style={{ marginTop: 34 }}
          >
            Buscar barbearias <ArrowRight />
          </LinkApp>
        </div>

        <div className="col-visual rev" aria-hidden="true">
          <div className="painel" style={{ padding: 22 }}>
            <div
              style={{
                position: "relative",
                height: 170,
                borderRadius: 16,
                overflow: "hidden",
                marginBottom: 18,
                background: "var(--card-secundario)",
              }}
            >
              <Image
                src="/imagens/capa-barbearia-hd.webp"
                alt=""
                fill
                sizes="(max-width: 980px) 90vw, 520px"
                style={{ objectFit: "cover" }}
              />
            </div>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "start", gap: 10 }}>
              <div>
                <h3>Barbearia Dom Barzzo</h3>
                <div className="mini" style={{ marginTop: 4 }}>
                  <span className="estrelas">★★★★★</span> 4,9 · Moema, São Paulo
                </div>
              </div>
              <span className="badge b-ok">Aberta agora</span>
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(4,1fr)", gap: 8, margin: "18px 0" }}>
              {FOTOS_GALERIA.map((foto) => (
                <div
                  key={foto}
                  style={{
                    position: "relative",
                    aspectRatio: "1",
                    borderRadius: 12,
                    overflow: "hidden",
                    background: "var(--card-secundario)",
                  }}
                >
                  <Image
                    src={foto}
                    alt=""
                    fill
                    sizes="120px"
                    style={{ objectFit: "cover" }}
                  />
                </div>
              ))}
              <div
                style={{
                  aspectRatio: "1",
                  borderRadius: 12,
                  background: "var(--card-terciario)",
                  display: "grid",
                  placeItems: "center",
                  fontWeight: 700,
                }}
              >
                +12
              </div>
            </div>
            <div className="agenda">
              <h5>Avaliações recentes</h5>
              <div className="bloco">
                <b>
                  Atendimento pontual <span className="estrelas" style={{ fontSize: 11 }}>★★★★★</span>
                </b>
                <small>&ldquo;Corte impecável e sem fila.&rdquo;</small>
              </div>
              <div className="bloco">
                <b>
                  Ambiente ótimo <span className="estrelas" style={{ fontSize: 11 }}>★★★★★</span>
                </b>
                <small>&ldquo;Fácil de agendar pelo app.&rdquo;</small>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

export function ParaBarbearias() {
  const destaques = [
    { Icone: CalendarDays, titulo: "Agenda sem conflito", texto: "Horários, bloqueios e jornada de cada profissional, tudo em um só lugar." },
    { Icone: LineChart, titulo: "Relatórios que ajudam a decidir", texto: "Atendimentos, faturamento, ticket médio e ocupação, geral ou por profissional." },
    { Icone: ShieldCheck, titulo: "Visível na busca dos clientes", texto: "Seu perfil com fotos, serviços e avaliações atrai reservas direto do app." },
  ];
  const recursos = [
    { Icone: Users, titulo: "Equipe e convites", texto: "Cadastre profissionais, convide por e-mail e defina o que cada um enxerga." },
    { Icone: User, titulo: "Base de clientes", texto: "Histórico de atendimentos e contato de cada cliente à mão." },
    { Icone: Ticket, titulo: "Campanhas e cupons", texto: "Crie descontos por serviço, por faixa e por período, com limites de uso." },
    { Icone: ShoppingBag, titulo: "Produtos", texto: "Mostre os produtos que vende no seu perfil público." },
    { Icone: ImageIcon, titulo: "Galeria de fotos", texto: "Exiba seu melhor trabalho e escolha a foto de capa da busca." },
    { Icone: Network, titulo: "Matriz e filiais", texto: "Gerencie várias unidades da mesma rede com uma única assinatura." },
  ];
  const agenda = [
    { hora: "09:00", nome: "Carlos M. · Corte", com: "com Rafael", badge: "b-ok", status: "Concluído" },
    { hora: "10:30", nome: "Pedro S. · Corte + Barba", com: "com Lucas", badge: "b-info", status: "Em atendimento" },
    { hora: "11:15", nome: "André L. · Barba", com: "com Rafael", badge: "b-alerta", status: "Confirmado" },
    { hora: "14:00", nome: "João P. · Corte", com: "com Lucas", badge: "b-alerta", status: "Confirmado" },
  ];
  return (
    <section id="para-barbearias">
      <div className="wrap duas inverte">
        <div className="col-visual rev" aria-hidden="true">
          <div className="painel">
            <div className="painel-topo">
              <i className="ponto" />
              <i className="ponto" />
              <i className="ponto" />
              <span>Painel do parceiro</span>
            </div>
            <div className="kpis">
              <div className="kpi">
                <small>Hoje</small>
                <b>14</b>
                <em>atendimentos</em>
              </div>
              <div className="kpi">
                <small>Faturamento</small>
                <b>R$ 1.240</b>
                <em>+12% na semana</em>
              </div>
              <div className="kpi">
                <small>Ocupação</small>
                <b>82%</b>
                <em>agenda cheia</em>
              </div>
            </div>
            <div className="agenda">
              <h5>Agenda de hoje</h5>
              {agenda.map((a) => (
                <div key={a.hora} className="slot">
                  <time>{a.hora}</time>
                  <div className="bloco">
                    <b>{a.nome}</b>
                    <small>{a.com}</small>
                  </div>
                  <span className={`badge ${a.badge}`}>{a.status}</span>
                </div>
              ))}
            </div>
          </div>
        </div>

        <div className="rev">
          <span className="eyebrow">Para barbearias</span>
          <h2 style={{ margin: "18px 0 16px" }}>
            Gestão completa e <span className="destaque">novos clientes</span> no mesmo lugar
          </h2>
          <p className="lead">
            Organize a agenda, a equipe e o caixa. E apareça para quem está buscando uma barbearia agora.
          </p>
          <ul className="lista">
            {destaques.map(({ Icone, titulo, texto }) => (
              <li key={titulo}>
                <div className="icone">
                  <Icone />
                </div>
                <div>
                  <b>{titulo}</b>
                  <span>{texto}</span>
                </div>
              </li>
            ))}
          </ul>
          <a href="#planos" className="btn btn-principal" style={{ marginTop: 34 }}>
            Testar 30 dias grátis <ArrowRight />
          </a>
        </div>
      </div>

      <div className="wrap">
        <div className="recursos">
          {recursos.map(({ Icone, titulo, texto }) => (
            <div key={titulo} className="recurso rev">
              <div className="icone">
                <Icone />
              </div>
              <h3>{titulo}</h3>
              <p>{texto}</p>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

const PASSOS_INFLUENCIADOR = [
  { Icone: User, titulo: "Cadastre-se", texto: "Crie sua conta de influenciador no app Parceiro do Barzzo." },
  { Icone: Ticket, titulo: "Tenha seu cupom exclusivo", texto: "Você cria o seu cupom e o Barzzo aprova antes de ele valer." },
  { Icone: Megaphone, titulo: "Divulgue para seus seguidores", texto: "Quem usar o seu cupom ao agendar ganha desconto na reserva." },
  { Icone: LineChart, titulo: "Acompanhe e receba", texto: "Veja as reservas feitas com o seu cupom e a sua comissão no painel." },
];

export function Influenciadores() {
  return (
    <section id="influenciadores">
      <div className="wrap">
        <div className="cabeca-secao rev">
          <span className="eyebrow">Programa de influenciadores</span>
          <h2>
            Indique o Barzzo e <span className="destaque">ganhe comissão</span>
          </h2>
          <p>
            Para quem produz conteúdo de beleza e cuidados masculinos: você divulga um cupom exclusivo, seus
            seguidores ganham desconto no agendamento e você recebe comissão a cada reserva concluída.
          </p>
        </div>

        <div className="influ-grade">
          <ol className="influ-passos">
            {PASSOS_INFLUENCIADOR.map(({ Icone, titulo, texto }, i) => (
              <li key={titulo} className="influ-passo rev">
                <span className="influ-num" aria-hidden="true">
                  {i + 1}
                </span>
                <div>
                  <h3>{titulo}</h3>
                  <p>{texto}</p>
                </div>
                <Icone className="influ-icone" aria-hidden="true" />
              </li>
            ))}
          </ol>

          <div className="influ-card rev">
            <div className="cupom" aria-hidden="true">
              <small>Seu cupom exclusivo</small>
              <b>SEUCUPOM</b>
              <p className="cupom-rotulo">Desconto para quem agendar com o seu cupom</p>
              <div>
                <span>
                  <strong>15%</strong>na 1ª reserva
                </span>
                <span>
                  <strong>5%</strong>nas seguintes
                </span>
              </div>
            </div>
            <ul className="influ-ganhos">
              <li>
                <Check aria-hidden="true" /> Comissão a cada reserva concluída com o seu cupom
              </li>
              <li>
                <Check aria-hidden="true" /> Painel próprio com reservas e comissão pendente e paga
              </li>
              <li>
                <Check aria-hidden="true" /> Cupom aprovado pelo Barzzo
              </li>
            </ul>
            <LinkApp
              app="parceiro"
              caminho="/influenciador/cadastro"
              target="_blank"
              rel="noopener noreferrer"
              className="btn"
            >
              Quero ser influenciador <ArrowRight />
            </LinkApp>
          </div>
        </div>
      </div>
    </section>
  );
}

const DUVIDAS = [
  { p: "O cliente paga alguma coisa para usar o Barzzo?", r: "Não. Buscar, escolher e reservar é grátis para o cliente. Quem assina é a barbearia." },
  { p: "Preciso criar conta para ver horários?", r: "Não. Você pode explorar barbearias e montar sua reserva sem login. A conta só é pedida na hora de confirmar o agendamento." },
  { p: "Como funciona o teste grátis das barbearias?", r: "São 30 dias sem precisar de cartão. Ao fim do teste, a barbearia escolhe um plano para continuar aparecendo na busca e recebendo novos agendamentos." },
  { p: "Posso cancelar a assinatura?", r: "Sim. Com reembolso integral em até 7 dias após a contratação. Depois disso, o acesso segue até o fim do período já pago." },
  { p: "Tenho mais de uma unidade. Como fica?", r: "Os planos Growth e Rede permitem cadastrar filiais. A filial herda a assinatura da matriz e tudo é gerenciado em conjunto." },
  { p: "Quais formas de pagamento a barbearia pode usar?", r: "Cartão de crédito ou Pix, com cobrança mensal, semestral ou anual. Ciclos maiores têm desconto." },
];

export function Duvidas() {
  return (
    <section id="duvidas" className="alt">
      <div className="wrap">
        <div className="cabeca-secao rev">
          <span className="eyebrow">Dúvidas frequentes</span>
          <h2>
            Ficou com <span className="destaque">alguma dúvida?</span>
          </h2>
        </div>
        <div className="faq">
          {DUVIDAS.map((d, i) => (
            <details key={d.p} className="rev" open={i === 0}>
              <summary>{d.p}</summary>
              <p>{d.r}</p>
            </details>
          ))}
        </div>
      </div>
    </section>
  );
}

export function ChamadaFinal() {
  return (
    <section className="cta">
      <div className="wrap">
        <div className="cta-caixa rev">
          <h2>
            Seu próximo corte está a <span className="destaque">um toque</span> de distância
          </h2>
          <p className="lead" style={{ margin: "16px auto 0" }}>
            Seja cliente ou dono de barbearia, comece agora.
          </p>
          <div className="cta-botoes">
            <LinkApp app="cliente" className="btn btn-principal">
              <Scissors /> Buscar barbearias
            </LinkApp>
            <LinkApp
              app="parceiro"
              target="_blank"
              rel="noopener noreferrer"
              className="btn btn-sec"
            >
              Cadastrar minha barbearia
            </LinkApp>
          </div>
        </div>
      </div>
    </section>
  );
}

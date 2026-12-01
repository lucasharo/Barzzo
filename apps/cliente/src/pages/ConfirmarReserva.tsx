
import * as React from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import {
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  CardDescription,
  Alert,
  AlertDescription,
  LoadingSpinner,
} from "@barzzo/ui";
import { criarClienteSupabaseBrowser } from "@barzzo/supabase";
import {
  obterRascunhoReserva,
  limparRascunhoReserva,
  selecionarProfissionalMenorCarga,
  listarServicosRascunhoReserva,
} from "@barzzo/dominio";
import { formatarData } from "@barzzo/utilitarios";
import type { RascunhoReserva, SlotDisponivel } from "@barzzo/tipos";
import {
  CheckCircle,
  Calendar,
  Clock,
  Scissors,
  AlertTriangle,
  ArrowRight,
  ShieldCheck,
  User,
} from "lucide-react";

export default function PaginaConfirmacaoReservaPosLogin() {
  const params = useParams();
  const navigate = useNavigate();
  const slug = params.slug as string;

  const [carregando, setCarregando] = React.useState(true);
  const [confirmando, setConfirmando] = React.useState(false);
  const [concluido, setConcluido] = React.useState(false);
  const [agendamentoIdCriado, setAgendamentoIdCriado] = React.useState<string | null>(null);

  const [rascunho, setRascunho] = React.useState<RascunhoReserva | null>(null);
  const [horarioConflitante, setHorarioConflitante] = React.useState(false);
  const [motivoConflito, setMotivoConflito] = React.useState<"cliente_conflito" | "profissional_ocupado">("profissional_ocupado");
  const [horariosAlternativos, setHorariosAlternativos] = React.useState<SlotDisponivel[]>([]);
  const [novoSlotEscolhido, setNovoSlotEscolhido] = React.useState<string | null>(null);

  const [erro, setErro] = React.useState<string | null>(null);

  function converterParaIsoUtc(dataStr: string, horarioStr: string): string {
    const [ano, mes, dia] = dataStr.split("-").map(Number);
    const [h, m] = horarioStr.split(":").map(Number);
    const dataLocal = new Date(ano, mes - 1, dia, h, m, 0, 0);
    return dataLocal.toISOString();
  }

  React.useEffect(() => {
    processarConfirmacao();
  }, []);

  async function processarConfirmacao() {
    try {
      setCarregando(true);
      const supabase = criarClienteSupabaseBrowser();
      const {
        data: { session },
      } = await supabase.auth.getSession();

      if (!session) {
        // Redireciona para entrar se por algum motivo a sessão não existir
        navigate(`/entrar?retorno=${encodeURIComponent(`/reservar/${slug}/confirmar`)}`);
        return;
      }

      const draft = obterRascunhoReserva();
      if (!draft || draft.barbearia_slug !== slug) {
        setErro("Rascunho de reserva não encontrado ou expirado.");
        setCarregando(false);
        return;
      }

      setRascunho(draft);

      // Revalidar disponibilidade do slot em tempo real
      const resultadoChecagem = await verificarSeHorarioEstaLivre(draft, session.user.id);

      if (!resultadoChecagem.livre) {
        setMotivoConflito(resultadoChecagem.motivo || "profissional_ocupado");
        setHorarioConflitante(true);
        await carregarHorariosAlternativos(draft);
      } else {
        // Horário livre! Confirmar reserva imediatamente
        await efetivarReserva(draft, session.user.id);
      }
    } catch {
      setErro("Falha ao processar a confirmação da sua reserva.");
    } finally {
      setCarregando(false);
    }
  }

  async function verificarSeHorarioEstaLivre(
    draft: RascunhoReserva,
    clienteId: string
  ): Promise<{ livre: boolean; motivo?: "cliente_conflito" | "profissional_ocupado" }> {
    try {
      const supabase = criarClienteSupabaseBrowser();
      // A RPC recalcula a duração atual dos serviços e verifica a agenda do profissional.
      const { data: slots, error: erroSlots } = await (supabase.rpc as any)("buscar_horarios_disponiveis_multiplos_servicos", {
        p_barbearia_id: draft.barbearia_id,
        p_servicos_ids: listarServicosRascunhoReserva(draft).map((servico) => servico.servico_id),
        p_data: draft.data,
        p_profissional_id: draft.profissional_id,
      });

      if (erroSlots) return { livre: false, motivo: "profissional_ocupado" };
      const horariosDisponiveis = (slots || []) as SlotDisponivel[];
      const slotDisponivel = horariosDisponiveis.find(
        (slot) => slot.horario === draft.horario &&
          (!draft.profissional_id || slot.profissional_id === draft.profissional_id)
      );

      if (!slotDisponivel) {
        return { livre: false, motivo: "profissional_ocupado" };
      }

      const [h, m] = draft.horario.split(":").map(Number);
      const minFim = h * 60 + m + slotDisponivel.duracao_minutos;
      const horaFimStr = `${String(Math.floor(minFim / 60)).padStart(2, "0")}:${String(minFim % 60).padStart(2, "0")}`;
      const dataInicioIso = converterParaIsoUtc(draft.data, draft.horario);
      const dataFimIso = converterParaIsoUtc(draft.data, horaFimStr);

      // Também impede que o cliente marque outro compromisso sobreposto em outro profissional.
      const { data: agCliente, error: erroAgCliente } = await supabase
        .from("agendamentos")
        .select("id")
        .eq("cliente_id", clienteId)
        .not("status", "in", '("cancelado","nao_compareceu")')
        .lt("inicio_previsto", dataFimIso)
        .gt("fim_previsto", dataInicioIso);

      if (erroAgCliente) return { livre: false, motivo: "cliente_conflito" };
      if (agCliente && agCliente.length > 0) {
        return { livre: false, motivo: "cliente_conflito" };
      }

      return { livre: true };
    } catch {
      return { livre: false, motivo: "profissional_ocupado" };
    }
  }

  async function carregarHorariosAlternativos(draft: RascunhoReserva) {
    try {
      const supabase = criarClienteSupabaseBrowser();
      const { data: slots, error: erroSlots } = await (supabase.rpc as any)("buscar_horarios_disponiveis_multiplos_servicos", {
        p_barbearia_id: draft.barbearia_id,
        p_servicos_ids: listarServicosRascunhoReserva(draft).map((servico) => servico.servico_id),
        p_data: draft.data,
        p_profissional_id: draft.profissional_id,
      });

      if (erroSlots) return;

      const horarios = (slots || []) as SlotDisponivel[];
      setHorariosAlternativos(horarios);
      if (horarios.length > 0) {
        setNovoSlotEscolhido(horarios[0].horario);
      }
    } catch {
      // Silencioso
    }
  }

  async function efetivarReserva(draft: RascunhoReserva, authUserId: string) {
    try {
      setConfirmando(true);
      setErro(null);
      const supabase = criarClienteSupabaseBrowser();

      const { data: usuarioDb } = await (supabase.from("usuarios") as any)
        .select("nome, telefone")
        .eq("id", authUserId)
        .single();

      let profId = draft.profissional_id;
      if (!profId) {
        // A RPC já retorna apenas profissionais habilitados para todos os serviços.
        const { data: slotsValidos } = await (supabase.rpc as any)("buscar_horarios_disponiveis_multiplos_servicos", {
          p_barbearia_id: draft.barbearia_id,
          p_servicos_ids: listarServicosRascunhoReserva(draft).map((servico) => servico.servico_id),
          p_data: draft.data,
          p_profissional_id: null,
        });
        const slotComProfissional = ((slotsValidos || []) as SlotDisponivel[]).find(
          (slot) => slot.horario === draft.horario
        );
        profId = slotComProfissional?.profissional_id || null;
      }

      if (!profId) {
        setErro("Nenhum profissional disponível para o atendimento.");
        return;
      }

      const { data: slotsRevalidados, error: erroRevalidacao } = await (supabase.rpc as any)(
        "buscar_horarios_disponiveis_multiplos_servicos",
        {
          p_barbearia_id: draft.barbearia_id,
          p_servicos_ids: listarServicosRascunhoReserva(draft).map((servico) => servico.servico_id),
          p_data: draft.data,
          p_profissional_id: profId,
        }
      );
      const slotRevalidado = ((slotsRevalidados || []) as SlotDisponivel[]).find(
        (slot) => slot.horario === draft.horario && slot.profissional_id === profId
      );
      if (erroRevalidacao || !slotRevalidado) {
        setMotivoConflito("profissional_ocupado");
        setHorarioConflitante(true);
        await carregarHorariosAlternativos(draft);
        return;
      }
      const [h, m] = draft.horario.split(":").map(Number);
      const minFim = h * 60 + m + slotRevalidado.duracao_minutos;
      const horaFimStr = `${String(Math.floor(minFim / 60)).padStart(2, "0")}:${String(minFim % 60).padStart(2, "0")}`;
      const inicioIso = converterParaIsoUtc(draft.data, draft.horario);
      const fimIso = converterParaIsoUtc(draft.data, horaFimStr);

      const precoFinal = draft.preco_final ?? draft.preco;

      // Inserir agendamento definitivo
      const codigoCupomLimpo = draft.codigo_cupom?.trim().toUpperCase();
      const obsFinal = codigoCupomLimpo
        ? draft.observacoes
          ? `${draft.observacoes} [Cupom: ${codigoCupomLimpo}]`
          : `[Cupom: ${codigoCupomLimpo}]`
        : draft.observacoes;

      const { data: novoAgendamento, error: erroAg } = await (supabase.from("agendamentos") as any)
        .insert({
          barbearia_id: draft.barbearia_id,
          cliente_id: authUserId,
          cliente_nome: usuarioDb?.nome || "Cliente Barzzo",
          cliente_telefone: usuarioDb?.telefone || null,
          profissional_id: profId,
          inicio_previsto: inicioIso,
          fim_previsto: fimIso,
          status: "confirmado",
          origem: "marketplace",
          observacoes: obsFinal,
          preco_total: precoFinal,
          duracao_total_minutos: slotRevalidado.duracao_minutos,
        })
        .select("id")
        .single();

      if (erroAg || !novoAgendamento) {
        if (erroAg?.message?.includes("uq_agendamento_cliente_sem_sobreposicao")) {
          setMotivoConflito("cliente_conflito");
          setHorarioConflitante(true);
          await carregarHorariosAlternativos(draft);
        } else if (erroAg?.message?.includes("uq_agendamento_sem_sobreposicao")) {
          setMotivoConflito("profissional_ocupado");
          setHorarioConflitante(true);
          await carregarHorariosAlternativos(draft);
        } else if (erroAg?.message?.includes("não está recebendo novos agendamentos")) {
          setErro("Esta barbearia não está recebendo novos agendamentos no momento.");
        } else {
          setErro("Falha ao salvar agendamento.");
        }
        return;
      }

      // Inserir o snapshot de cada serviço selecionado.
      const { error: erroServicos } = await (supabase.from("agendamentos_servicos") as any).insert(
        listarServicosRascunhoReserva(draft).map((servico) => ({
          agendamento_id: novoAgendamento.id,
          servico_id: servico.servico_id,
          nome_servico: servico.nome_servico,
          preco: servico.preco,
          duracao_minutos: servico.duracao_minutos,
        }))
      );
      if (erroServicos) {
        await (supabase.rpc as any)("atualizar_status_agendamento", {
          p_agendamento_id: novoAgendamento.id,
          p_novo_status: "cancelado",
        });
        setErro("Não foi possível salvar os serviços desta reserva.");
        return;
      }

      // Se houver cupom/influenciador utilizado, registrar uso atomicamente via RPC
      if (codigoCupomLimpo) {
        // A RPC localiza o cupom pelo código dentro da barbearia da reserva.
        const cupomId: string | null = null;

        const { error: erroUsoCupom } = await supabase.rpc("registrar_uso_cupom", {
          p_barbearia_id: draft.barbearia_id,
          p_cupom_id: cupomId,
          p_agendamento_id: novoAgendamento.id,
          p_cliente_id: authUserId,
          p_codigo: codigoCupomLimpo,
          p_influenciador_id: null,
        });
        if (erroUsoCupom) throw erroUsoCupom;
      }

      // Limpar rascunho persistido e atribuição
      limparRascunhoReserva();
      setAgendamentoIdCriado(novoAgendamento.id);
      setConcluido(true);
    } catch {
      setErro("Erro inesperado ao registrar reserva.");
    } finally {
      setConfirmando(false);
    }
  }

  async function handleEscolherNovoSlot() {
    if (!rascunho || !novoSlotEscolhido) return;
    const rascunhoAtualizado = { ...rascunho, horario: novoSlotEscolhido };
    setRascunho(rascunhoAtualizado);
    setHorarioConflitante(false);

    const supabase = criarClienteSupabaseBrowser();
    const {
      data: { session },
    } = await supabase.auth.getSession();

    if (session) {
      await efetivarReserva(rascunhoAtualizado, session.user.id);
    }
  }

  if (carregando || confirmando) {
    return (
      <div className="py-24 flex flex-col items-center justify-center gap-3">
        <LoadingSpinner tamanho="lg" />
        <p className="text-sm font-semibold">
          {confirmando ? "Confirmando seu agendamento..." : "Recuperando sua seleção..."}
        </p>
      </div>
    );
  }

  // TELA DE SUCESSO DEFINITIVO
  if (concluido) {
    return (
      <div className="max-w-xl mx-auto py-12 flex flex-col items-center text-center gap-6">
        <CheckCircle className="h-16 w-16 text-[#16A34A]" />

        <div>
          <h1 className="text-2xl md:text-3xl font-extrabold text-[#16A34A]">
            Agendamento Confirmado!
          </h1>
          <p className="text-sm opacity-75 mt-2">
            Sua reserva foi gravada com sucesso na agenda da barbearia.
          </p>
        </div>

        {rascunho && (
          <Card camada="primaria" className="w-full text-left p-4">
            <div className="flex flex-col gap-2 text-sm">
              <div className="flex justify-between">
                <span className="opacity-60">Barbearia:</span>
                <span className="font-bold">{rascunho.barbearia_nome}</span>
              </div>
              <div className="flex flex-col gap-2">
                <span className="opacity-60">Serviços:</span>
                <ul className="flex flex-col gap-1">
                  {listarServicosRascunhoReserva(rascunho).map((servico) => (
                    <li key={servico.servico_id} className="flex justify-between gap-3">
                      <span className="font-bold">{servico.nome_servico}</span>
                      <span className="shrink-0">{servico.duracao_minutos} min</span>
                    </li>
                  ))}
                </ul>
              </div>
              <div className="flex justify-between">
                <span className="opacity-60">Duração total:</span>
                <span className="font-bold">{rascunho.duracao_minutos} minutos</span>
              </div>
              <div className="flex justify-between">
                <span className="opacity-60">Horário:</span>
                <span className="font-bold text-[#B45A2B]">
                  {formatarData(rascunho.data)} às {rascunho.horario}
                </span>
              </div>
              <div className="flex justify-between pt-2 border-t border-neutral-200 dark:border-neutral-800">
                <span className="opacity-60">Valor:</span>
                <span className="font-bold">
                  {new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(rascunho.preco)}
                </span>
              </div>
            </div>
          </Card>
        )}

        <div className="flex flex-col sm:flex-row items-center gap-3 w-full">
          <Link to="/agendamentos" className="w-full">
            <Button variante="principal" tamanho="lg" className="w-full">
              Ver Meus Agendamentos <ArrowRight className="h-4 w-4 ml-2" />
            </Button>
          </Link>
        </div>
      </div>
    );
  }

  // TELA DE CONFLITO DE CONCORRÊNCIA DURANTE O LOGIN
  if (horarioConflitante) {
    return (
      <div className="max-w-xl mx-auto py-10 flex flex-col gap-6">
        <div className="p-4 rounded-xl border border-amber-500/20 bg-amber-500/5 flex items-start gap-3">
          <AlertTriangle className="h-6 w-6 text-amber-500 shrink-0 mt-0.5" />
          <div className="text-xs">
            <strong className="block text-sm font-bold text-amber-500 mb-1">
              {motivoConflito === "cliente_conflito"
                ? "Conflito de Horário na sua Agenda"
                : "Horário acabou de ser ocupado!"}
            </strong>
            {motivoConflito === "cliente_conflito"
              ? `Você já possui um agendamento marcado neste mesmo horário (${rascunho?.horario}). Escolha outro horário livre abaixo para concluir este agendamento:`
              : `Enquanto você se autenticava, outro cliente acabou de reservar o horário das ${rascunho?.horario}. Não se preocupe: seu serviço continua salvo! Escolha outro dos horários livres abaixo para confirmar:`}
          </div>
        </div>

        <Card camada="primaria">
          <CardHeader>
            <CardTitle className="text-base font-bold">
              Horários Livres para {rascunho?.data}:
            </CardTitle>
            <CardDescription>
              Selecione um horário alternativo para finalizar:
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-5">
            {horariosAlternativos.length === 0 ? (
              <p className="text-sm opacity-60">
                Não há outros horários livres nesta data.{" "}
                <Link to={`/reservar/${slug}`} className="text-[#B45A2B] font-semibold underline">
                  Escolha outra data.
                </Link>
              </p>
            ) : (
              <div className="grid grid-cols-3 sm:grid-cols-4 gap-2">
                {Array.from(new Set(horariosAlternativos.map((s) => s.horario))).map((h) => {
                  const sel = novoSlotEscolhido === h;
                  return (
                    <Button
                      key={h}
                      type="button"
                      tamanho="sm"
                      variante={sel ? "principal" : "fantasma"}
                      leftIcon={<Clock className="h-3 w-3" />}
                      aria-pressed={sel}
                      onClick={() => setNovoSlotEscolhido(h)}
                      className={`w-full px-2 text-xs font-bold border ${sel ? "ring-2 ring-[#B45A2B]" : "border-neutral-200 dark:border-neutral-800 hover:border-[#B45A2B]"}`}
                    >
                      {h}
                    </Button>
                  );
                })}
              </div>
            )}

            <div className="flex flex-col-reverse sm:flex-row sm:items-center justify-between gap-3 pt-4 border-t border-neutral-200 dark:border-neutral-800">
              <Link to={`/reservar/${slug}`} className="w-full sm:w-auto">
                <Button variante="fantasma" tamanho="sm" className="w-full sm:w-auto">
                  Trocar Data
                </Button>
              </Link>
              <Button
                variante="principal"
                disabled={!novoSlotEscolhido}
                onClick={handleEscolherNovoSlot}
                className="w-full sm:w-auto"
              >
                Confirmar com {novoSlotEscolhido}
              </Button>
            </div>
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="max-w-xl mx-auto py-12 text-center flex flex-col items-center gap-4">
      {erro && (
        <Alert variante="erro">
          <AlertDescription>{erro}</AlertDescription>
        </Alert>
      )}
      <div className="flex items-center gap-3">
        <Link to={`/reservar/${slug}`}>
          <Button variante="principal">Voltar para o agendamento</Button>
        </Link>
        <Link to="/barbearias">
          <Button variante="secundario">Explorar outras barbearias</Button>
        </Link>
      </div>
    </div>
  );
}

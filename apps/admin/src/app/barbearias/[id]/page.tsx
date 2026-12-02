"use client";

import * as React from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import {
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  CardDescription,
  Label,
  Alert,
  AlertDescription,
  LoadingSpinner,
  Seletor,
} from "@barzzo/ui";
import { criarClienteSupabaseBrowser } from "@barzzo/supabase";
import { formatarAcaoAuditoria } from "@barzzo/dominio";
import {
  formatarData,
  formatarDataHora,
  classeStatusBadge,
  traduzirStatus,
} from "@barzzo/utilitarios";
import {
  Building2,
  ArrowLeft,
  Gift,
  AlertCircle,
  CheckCircle2,
  ExternalLink,
} from "lucide-react";

function textoLocal(b: any) {
  const local = [b.bairro, b.cidade].filter(Boolean).join(", ");
  return local ? `${local}${b.estado ? ` - ${b.estado}` : ""}` : "Não informado";
}

function Campo({ rotulo, valor }: { rotulo: string; valor: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-0.5">
      <span className="text-[11px] font-semibold uppercase tracking-wide opacity-50">{rotulo}</span>
      <span className="text-sm">{valor || "Não informado"}</span>
    </div>
  );
}

export default function PaginaGerenciarBarbearia() {
  const params = useParams<{ id: string }>();
  const id = params?.id;

  const [carregando, setCarregando] = React.useState(true);
  const [barbearia, setBarbearia] = React.useState<any | null>(null);
  const [matriz, setMatriz] = React.useState<any | null>(null);
  const [filiais, setFiliais] = React.useState<any[]>([]);
  const [assinatura, setAssinatura] = React.useState<any | null>(null);
  const [donos, setDonos] = React.useState<any[]>([]);
  const [logs, setLogs] = React.useState<any[]>([]);
  const [membros, setMembros] = React.useState<any[]>([]);
  const [profissionais, setProfissionais] = React.useState<any[]>([]);
  const [erro, setErro] = React.useState<string | null>(null);
  const [sucesso, setSucesso] = React.useState<string | null>(null);

  const [modalTrial, setModalTrial] = React.useState(false);
  const [diasExtensao, setDiasExtensao] = React.useState(30);
  const [motivo, setMotivo] = React.useState("");
  const [salvandoTrial, setSalvandoTrial] = React.useState(false);

  const [modalVinculo, setModalVinculo] = React.useState(false);
  const [candidatas, setCandidatas] = React.useState<any[]>([]);
  const [matrizEscolhida, setMatrizEscolhida] = React.useState("");
  const [salvandoVinculo, setSalvandoVinculo] = React.useState(false);

  const carregar = React.useCallback(async () => {
    if (!id) return;
    try {
      setCarregando(true);
      setErro(null);
      const supabase = criarClienteSupabaseBrowser("admin");

      const { data: b, error: erroB } = await (supabase.from("barbearias") as any)
        .select("*")
        .eq("id", id)
        .maybeSingle();
      if (erroB) throw erroB;
      if (!b) {
        setBarbearia(null);
        return;
      }
      setBarbearia(b);

      // A rede é sempre a matriz e suas filiais; a situação vale para o grupo todo.
      const raizId = b.matriz_id ?? b.id;
      let raiz = b;
      if (b.matriz_id) {
        const { data: m } = await (supabase.from("barbearias") as any)
          .select("*")
          .eq("id", b.matriz_id)
          .maybeSingle();
        raiz = m ?? b;
        setMatriz(m ?? null);
      } else {
        setMatriz(null);
      }

      const { data: fs } = await (supabase.from("barbearias") as any)
        .select("*")
        .eq("matriz_id", raizId)
        .order("criado_em", { ascending: true });
      setFiliais(fs || []);

      // Dados complementares: falha aqui não derruba a tela.
      const idsRede = [raizId, ...((fs || []).map((f: any) => f.id))];
      const [assRes, membrosRes, profRes, logsRes] = await Promise.all([
        (supabase.from("assinaturas") as any)
          .select("*, planos(nome, identificador)")
          .eq("barbearia_id", raiz.id)
          .order("criado_em", { ascending: false })
          .limit(1),
        (supabase.from("membros_barbearia") as any)
          .select("barbearia_id, usuario_id, papel, ativo, usuarios(nome, email, telefone)")
          .in("barbearia_id", idsRede),
        (supabase.from("profissionais") as any)
          .select("id, barbearia_id, usuario_id, nome, email, telefone, ativo")
          .in("barbearia_id", idsRede)
          .order("nome", { ascending: true }),
        (supabase.from("logs_auditoria") as any)
          .select("id, acao, criado_em, dados_novos, usuarios(nome), barbearias(nome)")
          .in("barbearia_id", idsRede)
          .order("criado_em", { ascending: false })
          .limit(20),
      ]);
      setAssinatura(assRes.data?.[0] ?? null);
      const membrosRede = membrosRes.data || [];
      setMembros(membrosRede);
      setDonos(membrosRede.filter((m: any) => m.barbearia_id === b.id && m.papel === "dono"));
      setProfissionais(profRes.data || []);
      setLogs(logsRes.data || []);
    } catch {
      setErro("Falha ao carregar a barbearia.");
    } finally {
      setCarregando(false);
    }
  }, [id]);

  React.useEffect(() => {
    carregar();
  }, [carregar]);

  const ehFilial = !!barbearia?.matriz_id;
  const raiz = ehFilial ? matriz : barbearia;
  const temRede = filiais.length > 0 || ehFilial;
  const suspensa = raiz?.status_assinatura === "suspensa";

  async function concederTrial() {
    if (!raiz || motivo.trim().length < 5) return;
    try {
      setSalvandoTrial(true);
      setErro(null);
      setSucesso(null);
      const supabase = criarClienteSupabaseBrowser("admin");
      const { error } = await (supabase.rpc as any)("conceder_extensao_trial", {
        p_barbearia_id: raiz.id,
        p_dias: diasExtensao,
        p_motivo: motivo.trim(),
      });
      if (error) throw error;
      setSucesso(`+${diasExtensao} dias de trial concedidos${temRede ? " para a rede inteira" : ""}.`);
      setModalTrial(false);
      setMotivo("");
      await carregar();
    } catch (e: any) {
      setErro(e?.message || "Erro ao registrar benefício de retenção comercial.");
    } finally {
      setSalvandoTrial(false);
    }
  }

  async function alternarSuspensao() {
    if (!raiz) return;
    const suspender = !suspensa;
    const confirmou = window.confirm(
      `Deseja realmente ${suspender ? "suspender" : "reativar"} "${raiz.nome}"${
        filiais.length > 0 ? " e todas as suas filiais" : ""
      }?`
    );
    if (!confirmou) return;
    try {
      setErro(null);
      setSucesso(null);
      const supabase = criarClienteSupabaseBrowser("admin");
      const { error } = await (supabase.rpc as any)("definir_suspensao_barbearia", {
        p_barbearia_id: raiz.id,
        p_suspender: suspender,
      });
      if (error) throw error;
      setSucesso(`"${raiz.nome}" ${suspender ? "suspensa" : "reativada"} com sucesso.`);
      await carregar();
    } catch (e: any) {
      setErro(e?.message || "Não foi possível alterar o status da barbearia.");
    }
  }

  async function abrirVinculo() {
    setMatrizEscolhida("");
    setModalVinculo(true);
    const supabase = criarClienteSupabaseBrowser("admin");
    const { data } = await (supabase.from("barbearias") as any)
      .select("id, nome, slug")
      .is("matriz_id", null)
      .neq("id", id)
      .order("nome", { ascending: true })
      .limit(500);
    setCandidatas(data || []);
  }

  async function vincular() {
    if (!barbearia || !matrizEscolhida) return;
    try {
      setSalvandoVinculo(true);
      setErro(null);
      setSucesso(null);
      const supabase = criarClienteSupabaseBrowser("admin");
      const { error } = await (supabase.rpc as any)("vincular_filial_admin", {
        p_filial_id: barbearia.id,
        p_matriz_id: matrizEscolhida,
      });
      if (error) throw error;
      setSucesso(`"${barbearia.nome}" agora é filial e segue a assinatura da matriz.`);
      setModalVinculo(false);
      await carregar();
    } catch (e: any) {
      setErro(e?.message || "Não foi possível vincular a unidade à rede.");
    } finally {
      setSalvandoVinculo(false);
    }
  }

  async function desvincular(filial: any) {
    if (!window.confirm(`Desvincular "${filial.nome}" da rede? Ela volta a ser uma barbearia independente.`)) return;
    try {
      setErro(null);
      setSucesso(null);
      const supabase = criarClienteSupabaseBrowser("admin");
      const { error } = await (supabase.rpc as any)("desvincular_filial_admin", {
        p_filial_id: filial.id,
      });
      if (error) throw error;
      setSucesso(`"${filial.nome}" foi desvinculada da rede.`);
      await carregar();
    } catch (e: any) {
      setErro(e?.message || "Não foi possível desvincular a unidade.");
    }
  }

  if (carregando && !barbearia) {
    return (
      <div className="p-12 text-center">
        <LoadingSpinner tamanho="md" className="text-[#B45A2B] mx-auto mb-2" />
        <span className="text-xs opacity-60">Carregando barbearia...</span>
      </div>
    );
  }

  if (!barbearia) {
    return (
      <div className="flex flex-col gap-4 pb-12">
        <Link href="/barbearias" className="inline-flex items-center gap-1 text-xs opacity-70 hover:opacity-100">
          <ArrowLeft className="h-3.5 w-3.5" /> Voltar para Barbearias
        </Link>
        <Alert variante="erro">
          <AlertCircle className="h-4 w-4" />
          <AlertDescription>{erro || "Barbearia não encontrada."}</AlertDescription>
        </Alert>
      </div>
    );
  }

  const unidadesRede = raiz ? [raiz, ...filiais] : filiais;

  return (
    <div className="flex flex-col gap-6 pb-12">
      <Link href="/barbearias" className="inline-flex items-center gap-1 text-xs opacity-70 hover:opacity-100 w-fit">
        <ArrowLeft className="h-3.5 w-3.5" /> Voltar para Barbearias
      </Link>

      {erro && (
        <Alert variante="erro">
          <AlertCircle className="h-4 w-4" />
          <AlertDescription>{erro}</AlertDescription>
        </Alert>
      )}
      {sucesso && (
        <Alert variante="sucesso" className="border-[#16A34A]/30 bg-[#16A34A]/10 text-[#16A34A]">
          <CheckCircle2 className="h-4 w-4 text-[#16A34A]" />
          <AlertDescription>{sucesso}</AlertDescription>
        </Alert>
      )}

      {/* Cabeçalho */}
      <div className="flex flex-col gap-1">
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-2xl md:text-3xl font-extrabold tracking-tight">{barbearia.nome}</h1>
          <span
            className={`text-[11px] font-bold px-2 py-0.5 rounded-full uppercase ${classeStatusBadge(barbearia.status_assinatura)}`}
          >
            {traduzirStatus(barbearia.status_assinatura)}
          </span>
          {temRede && (
            <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#B45A2B]">
              <Building2 className="h-3 w-3" />
              {ehFilial ? "Filial" : `Matriz · ${filiais.length} ${filiais.length === 1 ? "filial" : "filiais"}`}
            </span>
          )}
        </div>
        <span className="text-xs opacity-50 font-mono">slug: {barbearia.slug}</span>
      </div>

      {ehFilial && matriz && (
        <Alert>
          <Building2 className="h-4 w-4" />
          <AlertDescription className="flex flex-wrap items-center justify-between gap-3">
            <span>
              Esta unidade é filial de <strong>{matriz.nome}</strong>. Trial, plano e suspensão são
              gerenciados na matriz.
            </span>
            <Link href={`/barbearias/${matriz.id}`}>
              <Button variante="secundario" tamanho="sm" className="text-xs">
                <ExternalLink className="mr-1 h-3.5 w-3.5" /> Abrir matriz
              </Button>
            </Link>
          </AlertDescription>
        </Alert>
      )}

      <div className="grid gap-6 lg:grid-cols-2">
        {/* Dados */}
        <Card className="border border-neutral-200/80 dark:border-neutral-800 shadow-sm">
          <CardHeader className="pb-3">
            <CardTitle className="text-base">Dados da barbearia</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-4 sm:grid-cols-2">
            <Campo rotulo="Localização" valor={textoLocal(barbearia)} />
            <Campo rotulo="Endereço" valor={barbearia.endereco} />
            <Campo rotulo="Telefone" valor={barbearia.telefone} />
            <Campo rotulo="E-mail" valor={barbearia.email} />
            <Campo rotulo="Cadastrada em" valor={formatarData(barbearia.criado_em)} />
            <Campo rotulo="Onboarding" valor={barbearia.onboarding_concluido ? "Concluído" : "Pendente"} />
            <Campo
              rotulo={donos.length > 1 ? "Donos" : "Dono"}
              valor={
                donos.length
                  ? donos
                      .map((d) => d.usuarios?.nome || d.usuarios?.email)
                      .filter(Boolean)
                      .join(", ")
                  : null
              }
            />
            <Campo rotulo="Contato do dono" valor={donos[0]?.usuarios?.email} />
          </CardContent>
        </Card>

        {/* Assinatura */}
        <Card className="border border-neutral-200/80 dark:border-neutral-800 shadow-sm">
          <CardHeader className="pb-3">
            <CardTitle className="text-base">Assinatura</CardTitle>
            {temRede && (
              <CardDescription className="text-xs">
                Situação da rede, definida pela matriz{raiz ? ` (${raiz.nome})` : ""}.
              </CardDescription>
            )}
          </CardHeader>
          <CardContent className="grid gap-4 sm:grid-cols-2">
            <Campo
              rotulo="Situação"
              valor={
                <span
                  className={`text-[11px] font-bold px-2 py-0.5 rounded-full uppercase ${classeStatusBadge(raiz?.status_assinatura)}`}
                >
                  {traduzirStatus(raiz?.status_assinatura)}
                </span>
              }
            />
            <Campo rotulo="Fim do trial" valor={formatarData(raiz?.trial_fim)} />
            <Campo rotulo="Plano" valor={assinatura?.planos?.nome} />
            <Campo rotulo="Ciclo" valor={assinatura?.ciclo} />
            <Campo
              rotulo="Assinatura até"
              valor={assinatura?.data_fim ? formatarData(assinatura.data_fim) : null}
            />
            <Campo rotulo="Status da assinatura" valor={assinatura ? traduzirStatus(assinatura.status) : null} />
          </CardContent>
        </Card>
      </div>

      {/* Governança */}
      <Card className="border border-neutral-200/80 dark:border-neutral-800 shadow-sm">
        <CardHeader className="pb-3">
          <CardTitle className="text-base">Ações de governança</CardTitle>
          <CardDescription className="text-xs">
            {ehFilial
              ? "A situação desta unidade segue a matriz. Abra a matriz para conceder trial ou suspender."
              : filiais.length > 0
                ? "Estas ações valem para a matriz e todas as filiais. Tudo fica registrado na auditoria."
                : "Ações auditadas e registradas no histórico da barbearia."}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="flex flex-wrap items-center justify-end gap-2">
            {ehFilial ? (
              <Button
                variante="cancelar-simples"
                tamanho="sm"
                onClick={() => desvincular(barbearia)}
                className="text-xs min-h-[36px]"
              >
                Desvincular da rede
              </Button>
            ) : (
              <>
                {filiais.length === 0 && (
                  <Button
                    variante="fantasma"
                    tamanho="sm"
                    onClick={abrirVinculo}
                    className="text-xs min-h-[36px]"
                  >
                    <Building2 className="mr-1 h-3.5 w-3.5" /> Vincular à rede
                  </Button>
                )}
                <Button
                  variante="secundario"
                  tamanho="sm"
                  onClick={() => setModalTrial(true)}
                  className="text-xs min-h-[36px]"
                >
                  <Gift className="mr-1 h-3.5 w-3.5 text-[#B45A2B]" /> +30 Dias Trial
                </Button>
                <Button
                  variante={suspensa ? "principal" : "cancelar-destrutivo"}
                  tamanho="sm"
                  onClick={alternarSuspensao}
                  className="text-xs min-h-[36px]"
                >
                  {suspensa ? "Reativar" : "Suspender"}
                </Button>
              </>
            )}
          </div>
        </CardContent>
      </Card>

      {/* Unidades da rede */}
      {temRede && (
        <Card className="border border-neutral-200/80 dark:border-neutral-800 shadow-sm">
          <CardHeader className="pb-3">
            <CardTitle className="text-base">Unidades da rede</CardTitle>
            <CardDescription className="text-xs">
              Matriz e filiais do mesmo dono, gerenciadas em conjunto.
            </CardDescription>
          </CardHeader>
          <CardContent className="p-0">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs sm:text-sm">
                <thead className="bg-neutral-50 dark:bg-neutral-900 border-y border-neutral-200 dark:border-neutral-800 text-xs font-semibold opacity-70">
                  <tr>
                    <th className="p-4">Unidade</th>
                    <th className="p-4">Cidade / UF</th>
                    <th className="p-4">Status</th>
                    <th className="p-4">Vencimento Trial</th>
                    <th className="p-4 text-right">Gerenciar</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-neutral-200 dark:divide-neutral-800">
                  {unidadesRede.map((u) => (
                    <tr
                      key={u.id}
                      className={u.id === barbearia.id ? "bg-[#B45A2B]/5" : "hover:bg-neutral-500/5"}
                    >
                      <td className="p-4">
                        <strong className="block font-bold">{u.nome}</strong>
                        <span className="text-xs opacity-50 font-mono">slug: {u.slug}</span>
                        <span className="block text-[11px] opacity-60">
                          {u.matriz_id ? "Filial" : "Matriz"}
                        </span>
                      </td>
                      <td className="p-4 opacity-75">{textoLocal(u)}</td>
                      <td className="p-4">
                        <span
                          className={`text-[11px] font-bold px-2 py-0.5 rounded-full uppercase ${classeStatusBadge(u.status_assinatura)}`}
                        >
                          {traduzirStatus(u.status_assinatura)}
                        </span>
                      </td>
                      <td className="p-4 opacity-75">{formatarData(u.trial_fim)}</td>
                      <td className="p-4 text-right">
                        {u.id === barbearia.id ? (
                          <span className="text-xs opacity-60">Você está aqui</span>
                        ) : (
                          <Link href={`/barbearias/${u.id}`}>
                            <Button variante="secundario" tamanho="sm" className="text-xs min-h-[36px]">
                              Gerenciar
                            </Button>
                          </Link>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Equipe: profissionais de cada unidade (a matriz mostra também as filiais) */}
      <Card className="border border-neutral-200/80 dark:border-neutral-800 shadow-sm">
        <CardHeader className="pb-3">
          <CardTitle className="text-base">Equipe</CardTitle>
          <CardDescription className="text-xs">
            Profissionais cadastrados{temRede ? " em cada unidade da rede" : ""}.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-5">
          {(temRede ? unidadesRede : [barbearia]).map((u) => {
            const equipe = profissionais.filter((p) => p.barbearia_id === u.id);
            const idsDonos = new Set(
              membros
                .filter((m) => m.barbearia_id === u.id && m.papel === "dono" && m.ativo)
                .map((m) => m.usuario_id)
            );
            return (
              <div key={u.id} className="flex flex-col gap-2">
                {temRede && (
                  <span className="text-[11px] font-bold uppercase tracking-wider opacity-60">
                    {u.nome} · {u.matriz_id ? "Filial" : "Matriz"}
                  </span>
                )}
                {equipe.length === 0 ? (
                  <p className="text-xs opacity-60">Nenhum profissional cadastrado.</p>
                ) : (
                  <ul className="divide-y divide-neutral-200 dark:divide-neutral-800 rounded-lg border border-neutral-200 dark:border-neutral-800">
                    {equipe.map((p) => (
                      <li
                        key={p.id}
                        className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 text-sm"
                      >
                        <span className="flex items-center gap-2">
                          <strong className="font-semibold">{p.nome}</strong>
                          {p.usuario_id && idsDonos.has(p.usuario_id) && (
                            <span className="text-[11px] font-semibold text-[#B45A2B]">Dono</span>
                          )}
                          {!p.ativo && <span className="text-[11px] opacity-60">Inativo</span>}
                        </span>
                        <span className="text-xs opacity-60">
                          {[p.email, p.telefone].filter(Boolean).join(" · ")}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            );
          })}
        </CardContent>
      </Card>

      {/* Histórico */}
      <Card className="border border-neutral-200/80 dark:border-neutral-800 shadow-sm">
        <CardHeader className="pb-3">
          <CardTitle className="text-base">Histórico de governança</CardTitle>
          <CardDescription className="text-xs">Últimas 20 ações{temRede ? " da rede" : ""}.</CardDescription>
        </CardHeader>
        <CardContent className="p-0">
          {logs.length === 0 ? (
            <p className="p-6 text-center text-xs opacity-60">Nenhuma ação registrada.</p>
          ) : (
            <ul className="divide-y divide-neutral-200 dark:divide-neutral-800">
              {logs.map((l) => (
                <li key={l.id} className="flex flex-wrap items-center justify-between gap-2 px-6 py-3 text-xs">
                  <span>
                    <strong>{formatarAcaoAuditoria(l.acao)}</strong>
                    {temRede && l.barbearias?.nome ? ` · ${l.barbearias.nome}` : ""}
                    {l.usuarios?.nome ? ` · por ${l.usuarios.nome}` : ""}
                  </span>
                  <span className="opacity-60">{formatarDataHora(l.criado_em, true)}</span>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      {/* Modal: extensão de trial */}
      {modalTrial && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
          <Card className="w-full max-w-lg border border-neutral-200 dark:border-neutral-800 shadow-2xl">
            <CardHeader className="pb-3">
              <CardTitle className="text-base flex items-center gap-2">
                <Gift className="h-5 w-5 text-[#B45A2B]" /> Extensão de Trial (Retenção Comercial)
              </CardTitle>
              <CardDescription className="text-xs mt-1">
                Barbearia: <strong>{raiz?.nome}</strong>
                {filiais.length > 0 && " (vale para a matriz e todas as filiais)"}
              </CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col gap-4">
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="dias">Dias de Prorrogação</Label>
                <Seletor
                  className="w-full"
                  valor={String(diasExtensao)}
                  aoMudar={(val) => setDiasExtensao(Number(val))}
                  opcoes={[
                    { valor: "15", rotulo: "+15 dias adicionais" },
                    { valor: "30", rotulo: "+30 dias adicionais (Condicionado a proposta semestral)" },
                    { valor: "60", rotulo: "+60 dias adicionais" },
                  ]}
                />
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="motivo">
                  Motivo e Justificativa Comercial <span className="text-[#DC2626]">*</span>
                </Label>
                <textarea
                  id="motivo"
                  rows={3}
                  value={motivo}
                  onChange={(e) => setMotivo(e.target.value)}
                  placeholder="Ex: Cliente em negociação do plano Semestral; concedido trial para homologação."
                  className="w-full rounded-lg border border-neutral-300 dark:border-neutral-700 bg-transparent p-2.5 text-xs focus:outline-none focus:ring-2 focus:ring-[#B45A2B]"
                />
                <span className="text-[11px] opacity-60">
                  Esta ação é auditada e gravada no histórico permanente da barbearia.
                </span>
              </div>
              <div className="flex items-center justify-end gap-2 pt-3 border-t border-neutral-200 dark:border-neutral-800">
                <Button
                  type="button"
                  variante="fantasma"
                  disabled={salvandoTrial}
                  onClick={() => setModalTrial(false)}
                  className="text-xs min-h-[44px]"
                >
                  Cancelar
                </Button>
                <Button
                  type="button"
                  variante="principal"
                  disabled={salvandoTrial || motivo.trim().length < 5}
                  carregando={salvandoTrial}
                  onClick={concederTrial}
                  className="text-xs font-bold min-h-[44px]"
                >
                  Confirmar e Conceder Benefício
                </Button>
              </div>
            </CardContent>
          </Card>
        </div>
      )}

      {/* Modal: vincular à rede */}
      {modalVinculo && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
          <Card className="w-full max-w-lg border border-neutral-200 dark:border-neutral-800 shadow-2xl">
            <CardHeader className="pb-3">
              <CardTitle className="text-base flex items-center gap-2">
                <Building2 className="h-5 w-5 text-[#B45A2B]" /> Vincular à rede
              </CardTitle>
              <CardDescription className="text-xs mt-1">
                <strong>{barbearia.nome}</strong> passa a ser filial: segue o trial, o plano e a suspensão da
                matriz. As duas unidades precisam ter o mesmo dono. Ação auditada.
              </CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col gap-4">
              <div className="flex flex-col gap-1.5">
                <Label>Matriz</Label>
                <Seletor
                  className="w-full"
                  valor={matrizEscolhida}
                  aoMudar={(val) => setMatrizEscolhida(String(val))}
                  placeholder="Escolha a matriz"
                  opcoes={candidatas.map((x) => ({ valor: x.id, rotulo: `${x.nome} (${x.slug})` }))}
                />
              </div>
              <div className="flex items-center justify-end gap-2 pt-3 border-t border-neutral-200 dark:border-neutral-800">
                <Button
                  type="button"
                  variante="fantasma"
                  disabled={salvandoVinculo}
                  onClick={() => setModalVinculo(false)}
                  className="text-xs min-h-[44px]"
                >
                  Cancelar
                </Button>
                <Button
                  type="button"
                  variante="principal"
                  disabled={salvandoVinculo || !matrizEscolhida}
                  carregando={salvandoVinculo}
                  onClick={vincular}
                  className="text-xs font-bold min-h-[44px]"
                >
                  Vincular
                </Button>
              </div>
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
}

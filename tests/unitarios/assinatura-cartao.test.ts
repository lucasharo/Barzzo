import { describe, expect, it, vi } from "vitest";
// @ts-expect-error utilitário JS das rotas de /api
import { calcularCredito, classificarPedido } from "../../apps/parceiro/api/_calculo-assinatura.js";
// @ts-expect-error módulo JS da Edge Function
import { conciliarAssinatura } from "../../supabase/functions/_shared/conciliacao.js";
// @ts-expect-error módulo JS da Edge Function
import { assinaturaValida, tratarAcao, tratarNotificacao } from "../../supabase/functions/_shared/webhook.js";

const agora = new Date("2026-12-16T12:00:00Z");
const planos = {
  solo: { ordem: 1, preco_mensal: 49.9, preco_semestral: 249, preco_anual: 499 },
  pro: { ordem: 2, preco_mensal: 99.9, preco_semestral: 499, preco_anual: 999 },
  growth: { ordem: 3, preco_mensal: 189.9, preco_semestral: 949, preco_anual: 1899 },
};
// Pro mensal com 15 de 30 dias restantes.
const atual = { ciclo: "mensal", valor: 99.9, data_fim: "2026-12-31T12:00:00Z" };
const pedir = (extra: object) =>
  classificarPedido({ plano: planos.growth, ciclo: "mensal", planoPro: planos.pro, agora, ...extra });

describe("Troca de plano e crédito", () => {
  it("desconta o que não foi usado e cobra um ciclo novo", () => {
    expect(calcularCredito(atual, agora)).toBe(49.95);
    expect(pedir({ assinaturaAtual: atual, planoAtual: planos.pro })).toMatchObject({
      tipo: "upgrade", credito: 49.95, cobranca: 139.95, valorRecorrente: 189.9,
    });
  });

  it("permite trocar só o ciclo para um maior", () => {
    expect(pedir({ plano: planos.pro, ciclo: "anual", assinaturaAtual: atual, planoAtual: planos.pro }))
      .toMatchObject({ tipo: "upgrade", cobranca: 949.05 });
  });

  it("recusa redução de plano ou ciclo e a assinatura repetida", () => {
    expect(pedir({ plano: planos.solo, assinaturaAtual: atual, planoAtual: planos.pro }).tipo).toBe("recusada");
    expect(pedir({ assinaturaAtual: { ...atual, ciclo: "anual" }, planoAtual: planos.pro }).tipo).toBe("recusada");
    expect(pedir({ plano: planos.pro, assinaturaAtual: atual, planoAtual: planos.pro }).tipo).toBe("recusada");
  });

  it("no teste agenda qualquer plano (Growth e Rede inclusive) e cobra na hora só depois dele", () => {
    const trialFim = "2026-12-30T00:00:00Z";
    expect(pedir({ plano: planos.pro, trialFim })).toMatchObject({ tipo: "agendada", inicioCobranca: "2026-12-30T00:00:00.000Z" });
    expect(pedir({ trialFim })).toMatchObject({ tipo: "agendada", inicioCobranca: "2026-12-30T00:00:00.000Z" });
    expect(pedir({ plano: planos.pro, trialFim: "2026-12-01T00:00:00Z" }).tipo).toBe("imediata");
  });
});

function bancoFalso(assinatura: Record<string, unknown>) {
  const rpc = vi.fn(async () => ({ data: "ok", error: null }));
  const from = () => {
    const q: any = {
      select: () => q, eq: () => q, or: () => q, update: () => q,
      limit: () => ({ maybeSingle: async () => ({ data: assinatura, error: null }), then: (ok: any) => ok({ data: [], error: null }) }),
      maybeSingle: async () => ({ data: assinatura, error: null }),
    };
    return q;
  };
  return { rpc, from };
}

describe("Conciliação com o Mercado Pago", () => {
  const responder = (faturas: object[]) =>
    vi.fn(async (url: string) => ({
      ok: true, status: 200,
      json: async () => (url.includes("authorized_payments") ? { results: faturas } : { id: "sub1", status: "authorized" }),
    }));

  it("autorização sem fatura aprovada não registra pagamento", async () => {
    vi.stubGlobal("fetch", responder([]));
    const banco = bancoFalso({ id: "a1", status: "pendente" });
    await conciliarAssinatura(banco, "token", "sub1");
    expect(banco.rpc.mock.calls.map((c: any[]) => c[0])).toEqual(["atualizar_recorrencia_assinatura"]);
    vi.unstubAllGlobals();
  });

  it("aplica as faturas em ordem, cada uma conforme o status", async () => {
    vi.stubGlobal("fetch", responder([
      { date_created: "2026-02-01", payment: { id: 2, status: "approved" }, transaction_amount: 10 },
      { date_created: "2026-01-01", payment: { id: 1, status: "rejected" }, transaction_amount: 10 },
      { date_created: "2026-03-01", payment: { id: 3, status: "refunded" } },
      { date_created: "2026-04-01", payment: { id: 4, status: "in_process" } },
    ]));
    const banco = bancoFalso({ id: "a1", status: "ativa" });
    await conciliarAssinatura(banco, "token", "sub1");
    expect(banco.rpc.mock.calls.map((c: any[]) => c[0])).toEqual([
      "registrar_recusa_assinatura", "registrar_pagamento_assinatura",
      "registrar_estorno_assinatura", "atualizar_recorrencia_assinatura",
    ]);
    vi.unstubAllGlobals();
  });
});

function bancoDeEventos() {
  const gravacoes: any[] = [];
  const from = () => ({
    upsert: async (linha: any) => { gravacoes.push(linha); return { error: null }; },
    update: (linha: any) => ({ eq: async () => { gravacoes.push(linha); return { error: null }; } }),
  });
  return { gravacoes, from, rpc: vi.fn(async () => ({ data: {}, error: null })) };
}

describe("Webhook na Edge Function", () => {
  const notificar = (banco: object, segredo?: string) =>
    tratarNotificacao({
      supabase: banco, accessToken: "t", segredo, cabecalhos: {},
      query: {}, body: { type: "subscription_preapproval", data: { id: "sub1" } },
    });

  it("falha do Mercado Pago responde 500 e não marca como processado", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: false, status: 500, json: async () => ({}) })));
    const banco = bancoDeEventos();
    expect((await notificar(banco)).status).toBe(500);
    expect(banco.gravacoes.map((g) => g.status)).toEqual(["recebido", "erro"]);
    vi.unstubAllGlobals();
  });

  it("identificador inexistente é encerrado sem repetição", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: false, status: 404, json: async () => ({}) })));
    const banco = bancoDeEventos();
    expect((await notificar(banco)).status).toBe(200);
    expect(banco.gravacoes.at(-1).status).toBe("processado");
    vi.unstubAllGlobals();
  });

  it("confere a assinatura somente quando há segredo configurado", async () => {
    expect(await assinaturaValida(undefined, {}, "1")).toBe(true);
    expect(await assinaturaValida("s", {}, "1")).toBe(false);
    const { createHmac } = await import("node:crypto");
    const v1 = createHmac("sha256", "s").update("id:abc;request-id:r;ts:1;").digest("hex");
    expect(await assinaturaValida("s", { "x-signature": `ts=1,v1=${v1}`, "x-request-id": "r" }, "ABC")).toBe(true);
    expect((await notificar(bancoDeEventos(), "s")).status).toBe(401);
  });

  it("ações internas exigem a chave de serviço ou o segredo da rotina", async () => {
    const banco = bancoDeEventos();
    for (const body of [{ acao: "encerrar", barbearia_id: "b" }, { acao: "conciliar", preapproval_id: "s" }, { acao: "rotina" }]) {
      const r = await tratarAcao({ supabase: banco, accessToken: "t", chaveServico: "chave", cabecalhos: { authorization: "Bearer outra" }, body });
      expect(r.status).toBe(401);
    }
  });
});

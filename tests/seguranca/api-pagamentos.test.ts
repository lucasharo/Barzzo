import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
// @ts-expect-error utilitário JS das rotas de /api
import {
  aplicarCors,
  exigirGestorDaBarbearia,
  exigirSegredoDeCron,
  obterUrlWebhookMercadoPago,
} from "../../apps/parceiro/api/_seguranca.js";
// @ts-expect-error utilitário JS das rotas de /api
import { ehEmailTesteLegado, EMAIL_COMPRADOR_TESTE_BARBEARIA_02, extrairReferenciasDaRede, obterEmailPagadorMercadoPago, sanitizarRespostaMercadoPago } from "../../apps/parceiro/api/_mercado-pago.js";

const rota = (arquivo: string) =>
  readFileSync(new URL(`../../apps/parceiro/api/${arquivo}`, import.meta.url), "utf8");

function resposta() {
  const res: any = { statusCode: 200, headers: {} as Record<string, string>, corpo: undefined as unknown };
  res.status = (codigo: number) => {
    res.statusCode = codigo;
    return res;
  };
  res.json = (corpo: unknown) => {
    res.corpo = corpo;
    return res;
  };
  res.setHeader = (nome: string, valor: string) => {
    res.headers[nome] = valor;
  };
  res.end = vi.fn();
  return res;
}

function supabaseFalso(usuario: { id: string } | null, vinculos: Array<{ papel: string }>) {
  return {
    auth: { getUser: async () => ({ data: { user: usuario }, error: usuario ? null : new Error("inválido") }) },
    from: () => {
      const consulta: any = { select: () => consulta, eq: () => consulta, in: () => consulta, limit: async () => ({ data: vinculos }) };
      return consulta;
    },
  };
}

describe("API de pagamentos do Parceiro", () => {
  it("toda rota de assinatura exige gestor da barbearia e aplica CORS", () => {
    for (const arquivo of [
      "assinar-com-cartao.js",
      "trocar-cartao-renovacao.js",
      "reativar-assinatura.js",
      "desistir-assinatura.js",
      "cancelar-assinatura.js",
      "verificar-assinatura.js",
    ]) {
      const codigo = rota(arquivo);
      expect(codigo, arquivo).toContain("exigirGestorDaBarbearia(req, res");
      expect(codigo, arquivo).toContain("aplicarCors(req, res)");
    }
  });

  it("rotas de cron exigem o segredo", () => {
    for (const arquivo of ["cron/alertas-assinatura.js"]) {
      expect(rota(arquivo), arquivo).toContain("exigirSegredoDeCron(req, res)");
    }
  });

  it("verificar-assinatura informa o estado persistido sem confiar em retorno do checkout", () => {
    const codigo = rota("verificar-assinatura.js");
    expect(codigo).toContain(".from('assinaturas')");
    expect(codigo).toContain("assinatura?.status === 'ativa'");
    expect(codigo).not.toContain("payment_id");
    expect(codigo).not.toContain("api.mercadopago.com/v1/payments/");
  });

  it("sem token, com token inválido ou sem vínculo de gestor a chamada é negada", async () => {
    const semToken = resposta();
    expect(await exigirGestorDaBarbearia({ headers: {} }, semToken, supabaseFalso(null, []), "b1")).toBeNull();
    expect(semToken.statusCode).toBe(401);

    const invalido = resposta();
    expect(
      await exigirGestorDaBarbearia({ headers: { authorization: "Bearer x" } }, invalido, supabaseFalso(null, []), "b1")
    ).toBeNull();
    expect(invalido.statusCode).toBe(401);

    const semVinculo = resposta();
    expect(
      await exigirGestorDaBarbearia({ headers: { authorization: "Bearer x" } }, semVinculo, supabaseFalso({ id: "u" }, []), "b1")
    ).toBeNull();
    expect(semVinculo.statusCode).toBe(403);

    const ok = resposta();
    const usuario = await exigirGestorDaBarbearia(
      { headers: { authorization: "Bearer x" } },
      ok,
      supabaseFalso({ id: "u" }, [{ papel: "dono" }]),
      "b1"
    );
    expect(usuario).toEqual({ id: "u" });
  });

  it("CORS só libera origens conhecidas e responde ao preflight", () => {
    const permitida = resposta();
    expect(aplicarCors({ method: "OPTIONS", headers: { origin: "https://localhost" } }, permitida)).toBe(true);
    expect(permitida.headers["Access-Control-Allow-Origin"]).toBe("https://localhost");
    expect(permitida.statusCode).toBe(204);

    const producao = resposta();
    aplicarCors({ method: "OPTIONS", headers: { origin: "https://cliente.barzzo.io" } }, producao);
    expect(producao.headers["Access-Control-Allow-Origin"]).toBe("https://cliente.barzzo.io");

    const estranha = resposta();
    expect(aplicarCors({ method: "POST", headers: { origin: "https://malicioso.example" } }, estranha)).toBe(false);
    expect(estranha.headers["Access-Control-Allow-Origin"]).toBeUndefined();
  });

  it("notificações vão para a Edge Function do Supabase e aceitam URL explícita", () => {
    const webhook = process.env.MERCADO_PAGO_WEBHOOK_URL;
    const supabase = process.env.NEXT_PUBLIC_SUPABASE_URL;
    try {
      delete process.env.MERCADO_PAGO_WEBHOOK_URL;
      process.env.NEXT_PUBLIC_SUPABASE_URL = "https://projeto.supabase.co/";
      expect(obterUrlWebhookMercadoPago()).toBe("https://projeto.supabase.co/functions/v1/mercadopago-webhook");
      process.env.MERCADO_PAGO_WEBHOOK_URL = "https://custom.example/webhook";
      expect(obterUrlWebhookMercadoPago()).toBe("https://custom.example/webhook");
    } finally {
      if (webhook === undefined) delete process.env.MERCADO_PAGO_WEBHOOK_URL;
      else process.env.MERCADO_PAGO_WEBHOOK_URL = webhook;
      if (supabase === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_URL;
      else process.env.NEXT_PUBLIC_SUPABASE_URL = supabase;
    }
  });

  it("o endereço antigo só repassa a notificação e não encaminha ações internas", () => {
    const codigo = rota("webhooks/mercadopago.js");
    expect(codigo).toContain("/functions/v1/mercadopago-webhook");
    expect(codigo).toContain("const { acao: _acao, ...corpo }");
    expect(codigo).not.toContain("createClient");
    expect(codigo).not.toContain("Authorization");
  });

  it("build do Parceiro não inclui variáveis privadas do backend no bundle", () => {
    const config = readFileSync(new URL("../../apps/parceiro/vite.config.ts", import.meta.url), "utf8");
    expect(config).toContain('key.startsWith("VITE_")');
    expect(config).toContain('key.startsWith("NEXT_PUBLIC_")');
    expect(config).toContain('key !== "NEXT_PUBLIC_MERCADO_PAGO_PUBLIC_KEY"');
    expect(config).toContain('"process.env": JSON.stringify(publicEnv)');
    expect(config).not.toContain('"process.env": JSON.stringify(mergedEnv)');
  });

  it("a rota de assinatura não libera acesso: isso depende de fatura aprovada", () => {
    const codigo = rota("assinar-com-cartao.js");
    expect(codigo).toContain("preapproval.dados.status !== 'authorized'");
    expect(codigo).toContain("fetch('https://api.mercadopago.com/preapproval'");
    expect(codigo).toContain("status: 'pendente'");
    expect(codigo).toContain("conciliarAssinatura(");
    expect(codigo).not.toContain("status_assinatura");
    expect(codigo).not.toContain("status: 'ativa'");
    expect(codigo).not.toContain("/v1/payments");
    expect(codigo).not.toContain("MP_SANDBOX_");
    expect(codigo).not.toContain("MP_TEST_");
    expect(codigo).not.toContain("MP_DEV_");
  });

  it("cancela preapprovals usando o status aceito pelo Mercado Pago", () => {
    const nucleo = readFileSync(new URL("../../supabase/functions/_shared/conciliacao.js", import.meta.url), "utf8");
    for (const codigo of [nucleo, rota("assinar-com-cartao.js")]) {
      expect(codigo).toContain("status: 'cancelled'");
      expect(codigo).not.toContain("status: 'canceled'");
    }
  });

  it("aceita apenas cartão digitado na contratação, sem cartão salvo", () => {
    const codigo = rota("assinar-com-cartao.js");
    expect(codigo).toContain("if (!card_token && !simular)");
    expect(codigo).toContain("card_token_id: card_token");
    expect(codigo).toContain("obterCartaoDaAssinatura(");
    expect(codigo).toContain("frequency_type: 'months'");
    expect(codigo).toContain("status: 'authorized'");
    expect(codigo).not.toContain("novo_cartao");
    expect(codigo).not.toMatch(/card_id/);
    expect(codigo).not.toContain("listarCartoesMercadoPago");
    expect(codigo).not.toContain("criarTokenDeCartaoSalvo");
  });

  it("troca o cartão da renovação por PUT no preapproval, sem cobrança", () => {
    const codigo = rota("trocar-cartao-renovacao.js");
    expect(codigo).toContain("method: 'PUT', body: JSON.stringify({ card_token_id: card_token })");
    expect(codigo).not.toContain("transaction_amount");
    expect(codigo).not.toContain("/v1/payments");
    expect(codigo).toContain("obterCartaoDaAssinatura(");
  });

  it("envia o token do novo cartão direto à assinatura sem cadastrar e pedir outro CVV", () => {
    const codigo = readFileSync(new URL("../../apps/parceiro/src/pages/assinatura/Assinatura.tsx", import.meta.url), "utf8");
    const inicio = codigo.indexOf("async function lidarComNovoCartaoParaAssinatura");
    const fim = codigo.indexOf("// 2. Trocar o cartão que renova", inicio);
    const fluxoNovoCartao = codigo.slice(inicio, fim);
    expect(fluxoNovoCartao).toContain('chamarApi("/api/assinar-com-cartao"');
    expect(fluxoNovoCartao).toContain("card_token: cardToken");
    expect(fluxoNovoCartao).not.toContain('chamarApi("/api/salvar-cartao"');
  });

  it("a tela não lista nem escolhe cartões salvos", () => {
    const codigo = readFileSync(new URL("../../apps/parceiro/src/pages/assinatura/Assinatura.tsx", import.meta.url), "utf8");
    expect(codigo).not.toContain("MercadoPagoCartaoSalvoForm");
    expect(codigo).not.toContain("/api/listar-cartoes");
    expect(codigo).not.toContain("/api/remover-cartao");
    expect(codigo).not.toContain("/api/tornar-cartao-principal");
    expect(codigo).toContain('chamarApi("/api/trocar-cartao-renovacao"');
  });

  it("monta os campos seguros do cartão no formato CardForm do Mercado Pago", () => {
    const codigo = readFileSync(new URL("../../apps/parceiro/src/components/MercadoPagoCardForm.tsx", import.meta.url), "utf8");
    expect(codigo).toContain('expirationDate: { id: id("expiration-date")');
    expect(codigo).not.toContain("expirationMonth:");
    expect(codigo).not.toContain("expirationYear:");
    expect(codigo).toContain("iframe: true");
    expect(codigo).toContain('className="h-12 w-full overflow-hidden');
    expect(codigo).toContain("disabled={loading || !camposProntos}");
    expect(codigo).toContain('type="hidden" value={cardholderEmail}');
    expect(codigo).not.toContain('placeholder: "E-mail"');
  });

  it("não agenda cobrança recorrente local", () => {
    const config = readFileSync(new URL("../../apps/parceiro/vercel.json", import.meta.url), "utf8");
    expect(config).not.toContain("renovar-assinaturas");
    expect(() => rota("cron/renovar-assinaturas.js")).toThrow();
  });

  it("extrai e preserva as referências retornadas pelo Mercado Pago", () => {
    expect(extrairReferenciasDaRede({
      id: 123,
      expanded: { gateway: { reference: { network_transaction_id: "rede-1", network_transaction_link_id: "link-1" } } },
    })).toEqual({
      mercado_pago_referencia_id: "123",
      mercado_pago_network_transaction_id: "rede-1",
      mercado_pago_network_transaction_link_id: "link-1",
    });
  });

  it("retorna diagnóstico do Mercado Pago sem expor dados de cartão ou pagador", () => {
    expect(sanitizarRespostaMercadoPago({
      status: "rejected",
      status_detail: "cc_rejected_other_reason",
      message: "Pagamento recusado",
      token: "token-sensivel",
      payer: { email: "pagador@example.com" },
      card: { last_four_digits: "5682" },
      cause: [{ code: 1234, description: "Causa técnica" }],
    })).toEqual({
      status: "rejected",
      status_detail: "cc_rejected_other_reason",
      message: "Pagamento recusado",
      cause: [{ code: 1234, description: "Causa técnica" }],
    });
  });

  it("usa o comprador de teste fixo fora de produção e o e-mail real em produção", () => {
    const ambienteAnterior = process.env.VERCEL_ENV;
    try {
      process.env.VERCEL_ENV = "preview";
      expect(obterEmailPagadorMercadoPago("dono@barbearia.com", "barbearia-123")).toBe(EMAIL_COMPRADOR_TESTE_BARBEARIA_02);
      expect(EMAIL_COMPRADOR_TESTE_BARBEARIA_02).toMatch(/^test_user_\d+@testuser\.com$/);
      process.env.VERCEL_ENV = "production";
      expect(obterEmailPagadorMercadoPago(" dono@barbearia.com ", "barbearia-123")).toBe("dono@barbearia.com");
      expect(obterEmailPagadorMercadoPago("", "barbearia-123")).toBeNull();
    } finally {
      if (ambienteAnterior === undefined) delete process.env.VERCEL_ENV;
      else process.env.VERCEL_ENV = ambienteAnterior;
    }
    expect(ehEmailTesteLegado("test_payer_123@testuser.com")).toBe(true);
    expect(ehEmailTesteLegado("comprador@teste.com")).toBe(false);
  });

  it("cron sem CRON_SECRET configurado ou com segredo errado é negado", () => {
    const antes = process.env.CRON_SECRET;
    delete process.env.CRON_SECRET;
    const semSegredo = resposta();
    expect(exigirSegredoDeCron({ headers: {} }, semSegredo)).toBe(false);
    expect(semSegredo.statusCode).toBe(503);

    process.env.CRON_SECRET = "segredo";
    const errado = resposta();
    expect(exigirSegredoDeCron({ headers: { authorization: "Bearer outro" } }, errado)).toBe(false);
    expect(errado.statusCode).toBe(401);
    expect(exigirSegredoDeCron({ headers: { authorization: "Bearer segredo" } }, resposta())).toBe(true);

    if (antes === undefined) delete process.env.CRON_SECRET;
    else process.env.CRON_SECRET = antes;
  });
});

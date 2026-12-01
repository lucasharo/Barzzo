import { readFileSync } from "node:fs";
import { createHmac } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
// @ts-expect-error utilitário JS das rotas de /api
import {
  aplicarCors,
  exigirGestorDaBarbearia,
  exigirSegredoDeCron,
  obterUrlWebhookMercadoPago,
  validarAssinaturaWebhookMercadoPago,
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
      "salvar-cartao.js",
      "cancelar-assinatura.js",
      "remover-cartao.js",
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

  it("webhook de pagamento usa a URL de produção e aceita configuração explícita", () => {
    const webhookAnterior = process.env.MERCADO_PAGO_WEBHOOK_URL;
    const ambienteAnterior = process.env.VERCEL_ENV;

    try {
      delete process.env.MERCADO_PAGO_WEBHOOK_URL;
      process.env.VERCEL_ENV = "production";
      expect(obterUrlWebhookMercadoPago()).toBe(
        "https://parceiro.barzzo.io/api/webhooks/mercadopago"
      );

      process.env.MERCADO_PAGO_WEBHOOK_URL = "https://custom.example/webhook";
      expect(obterUrlWebhookMercadoPago()).toBe("https://custom.example/webhook");
    } finally {
      if (webhookAnterior === undefined) delete process.env.MERCADO_PAGO_WEBHOOK_URL;
      else process.env.MERCADO_PAGO_WEBHOOK_URL = webhookAnterior;
      if (ambienteAnterior === undefined) delete process.env.VERCEL_ENV;
      else process.env.VERCEL_ENV = ambienteAnterior;
    }
  });

  it("webhook valida a assinatura HMAC enviada pelo Mercado Pago", () => {
    const segredoAnterior = process.env.MERCADO_PAGO_WEBHOOK_SECRET;
    const ambienteAnterior = process.env.VERCEL_ENV;
    const segredo = "segredo-de-teste";
    const dataId = "123456";
    const requestId = "req-abc";
    const ts = "1704908010";
    const manifesto = `id:${dataId};request-id:${requestId};ts:${ts};`;
    const v1 = createHmac("sha256", segredo).update(manifesto).digest("hex");
    const req = {
      headers: { "x-signature": `ts=${ts},v1=${v1}`, "x-request-id": requestId },
      query: { "data.id": dataId },
      body: {},
    };

    try {
      process.env.MERCADO_PAGO_WEBHOOK_SECRET = segredo;
      process.env.VERCEL_ENV = "production";
      expect(validarAssinaturaWebhookMercadoPago(req)).toBe(true);
      expect(validarAssinaturaWebhookMercadoPago({ ...req, headers: { ...req.headers, "x-request-id": "req-otro" } })).toBe(false);

      delete process.env.MERCADO_PAGO_WEBHOOK_SECRET;
      expect(validarAssinaturaWebhookMercadoPago(req)).toBe(false);
    } finally {
      if (segredoAnterior === undefined) delete process.env.MERCADO_PAGO_WEBHOOK_SECRET;
      else process.env.MERCADO_PAGO_WEBHOOK_SECRET = segredoAnterior;
      if (ambienteAnterior === undefined) delete process.env.VERCEL_ENV;
      else process.env.VERCEL_ENV = ambienteAnterior;
    }
  });

  it("webhook registra e processa eventos sem usar catch em builders do Supabase", () => {
    const codigo = rota("webhooks/mercadopago.js");
    expect(codigo).toContain("const { error: erroRegistroEvento } = await supabase.from('eventos_webhook_mercadopago').insert({");
    expect(codigo).toContain("if (erroRegistroEvento?.code === '23505')");
    expect(codigo).toContain("if (erroRegistroEvento) throw erroRegistroEvento");
    expect(codigo).not.toContain(".insert({\n      evento_id: eventoId,");
    expect(codigo).not.toContain("}).catch(() => {})");
  });

  it("build do Parceiro não inclui variáveis privadas do backend no bundle", () => {
    const config = readFileSync(new URL("../../apps/parceiro/vite.config.ts", import.meta.url), "utf8");
    expect(config).toContain('key.startsWith("VITE_")');
    expect(config).toContain('key.startsWith("NEXT_PUBLIC_")');
    expect(config).toContain('key !== "NEXT_PUBLIC_MERCADO_PAGO_PUBLIC_KEY"');
    expect(config).toContain('"process.env": JSON.stringify(publicEnv)');
    expect(config).not.toContain('"process.env": JSON.stringify(mergedEnv)');
  });

  it("assinatura recorrente só ativa após resposta autorizada da API de Assinaturas", () => {
    const codigo = rota("assinar-com-cartao.js");
    expect(codigo).toContain("preapproval.dados.status !== 'authorized'");
    expect(codigo).toContain("fetch('https://api.mercadopago.com/preapproval'");
    expect(codigo).toContain("status_assinatura: 'ativo'");
    expect(codigo).not.toContain("status_assinatura: 'ativa'");
    expect(codigo).not.toContain("/v1/payments");
    expect(codigo).not.toContain("MP_SANDBOX_");
    expect(codigo).not.toContain("MP_TEST_");
    expect(codigo).not.toContain("MP_DEV_");
  });

  it("cancela preapprovals usando o status aceito pelo Mercado Pago", () => {
    for (const arquivo of ["assinar-com-cartao.js", "cancelar-assinatura.js", "remover-cartao.js"]) {
      const codigo = rota(arquivo);
      expect(codigo, arquivo).toContain("status: 'cancelled'");
      expect(codigo, arquivo).not.toContain("status: 'canceled'");
    }
  });

  it("cria assinatura recorrente com cartão salvo ou token novo validado uma vez no campo seguro de CVV", () => {
    const codigo = rota("assinar-com-cartao.js");
    expect(codigo).toContain("if (!card_token)");
    expect(codigo).toContain("const cartaoNovo = Boolean(novo_cartao)");
    expect(codigo).toContain("if (cartaoNovo)");
    expect(codigo).toContain("let idCartaoAutorizado = preapproval.dados.card_id");
    expect(codigo).toContain("listarCartoesMercadoPago(customerId, mpAccessToken)");
    expect(codigo).toContain("card_token_id: card_token");
    expect(codigo).not.toContain("criarTokenDeCartaoSalvo(mpAccessToken, selectedCardId)");
    expect(codigo).toContain("frequency_type: 'months'");
    expect(codigo).toContain("status: 'authorized'");
  });

  it("envia o token do novo cartão direto à assinatura sem cadastrar e pedir outro CVV", () => {
    const codigo = readFileSync(new URL("../../apps/parceiro/src/pages/assinatura/Assinatura.tsx", import.meta.url), "utf8");
    const inicio = codigo.indexOf("async function lidarComNovoCartaoParaAssinatura");
    const fim = codigo.indexOf("// 2. Ação para Salvar/Trocar Cartão de Renovação", inicio);
    const fluxoNovoCartao = codigo.slice(inicio, fim);
    expect(fluxoNovoCartao).toContain('chamarApi("/api/assinar-com-cartao"');
    expect(fluxoNovoCartao).toContain("card_token: cardToken");
    expect(fluxoNovoCartao).not.toContain('chamarApi("/api/salvar-cartao"');
    expect(fluxoNovoCartao).not.toContain("Informe o código de segurança");
  });

  it("só permite cadastrar cartão novo dentro do fluxo de assinatura", () => {
    const codigo = readFileSync(new URL("../../apps/parceiro/src/pages/assinatura/Assinatura.tsx", import.meta.url), "utf8");
    expect(codigo).not.toContain("modalTrocarCartaoAberto");
    expect(codigo).not.toContain("lidarComTrocarCartao");
    expect(codigo.match(/Cadastrar novo cartão/g)).toHaveLength(1);
    expect(codigo).toContain('aria-label="Selecionar cartão para assinatura"');
  });

  it("gera token de cartão salvo com o CVV em campo seguro do Mercado Pago", () => {
    const codigo = readFileSync(new URL("../../apps/parceiro/src/components/MercadoPagoCartaoSalvoForm.tsx", import.meta.url), "utf8");
    expect(codigo).toContain('mp.fields.create("securityCode"');
    expect(codigo).toContain("mp.fields.createCardToken({ cardId })");
    expect(codigo).not.toContain("securityCode: string");
    expect(codigo).not.toContain("initialEmail");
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

  it("deixa o erro ao excluir cartão visível no próprio bottom sheet", () => {
    const codigo = readFileSync(new URL("../../apps/parceiro/src/pages/assinatura/Assinatura.tsx", import.meta.url), "utf8");
    expect(codigo).toContain("{erroCartoes && <Alert variante=\"erro\" role=\"alert\"><AlertDescription>{erroCartoes}</AlertDescription></Alert>}");
    const api = rota("remover-cartao.js");
    expect(api).toContain("'Content-Type': 'application/json'");
    expect(api).toContain("erroMercadoPago('excluir o cartão'");
    expect(api).toContain("status: 'cancelled'");
    expect(api).not.toContain("criarTokenDeCartaoSalvo");
    expect(api).toContain("recorrencia_ativa: false");
    expect(codigo).toContain("Excluir o cartão principal cancela a renovação automática.");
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

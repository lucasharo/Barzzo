// Único ponto que consulta o Mercado Pago e atualiza assinaturas.
// Publicar com --no-verify-jwt: o Mercado Pago não envia JWT do Supabase.
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.39.8";
import { tratarAcao, tratarNotificacao } from "../_shared/webhook.js";

const json = (status: number, corpo: unknown) =>
  new Response(JSON.stringify(corpo), { status, headers: { "Content-Type": "application/json" } });

serve(async (req: Request) => {
  if (req.method === "GET") return json(200, { status: "ok" });
  if (req.method !== "POST") return json(405, { error: "Método não permitido." });

  const url = Deno.env.get("SUPABASE_URL");
  const chaveServico = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const accessToken = Deno.env.get("MERCADO_PAGO_ACCESS_TOKEN");
  if (!url || !chaveServico || !accessToken) return json(500, { error: "Configuração de ambiente incompleta." });

  let body: Record<string, any> = {};
  try {
    body = (await req.json()) || {};
  } catch {
    body = {};
  }
  const contexto = {
    supabase: createClient(url, chaveServico),
    accessToken,
    chaveServico,
    segredo: Deno.env.get("MERCADO_PAGO_WEBHOOK_SECRET"),
    cabecalhos: Object.fromEntries(req.headers),
    query: Object.fromEntries(new URL(req.url).searchParams),
    body,
  };
  const { status, corpo } = body.acao ? await tratarAcao(contexto) : await tratarNotificacao(contexto);
  return json(status, corpo);
});

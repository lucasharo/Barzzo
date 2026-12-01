import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const sql = readFileSync(
  resolve(__dirname, "../../supabase/migrations/20261201120000_assinatura_base_acesso.sql"),
  "utf8"
);

const ocorrencias = (trecho: string) => sql.split(trecho).length - 1;

describe("Task 14 — base de acesso da assinatura", () => {
  it("bloqueia novos agendamentos, busca e horários sem acesso válido", () => {
    expect(sql).toContain("BEFORE INSERT ON public.agendamentos");
    expect(ocorrencias("AND public.barbearia_pode_operar(b.id)")).toBe(1);
    expect(ocorrencias("IF NOT public.barbearia_pode_operar(p_barbearia_id)")).toBe(2);
  });

  it("restringe rotinas internas e mantém detalhes fora do acesso anônimo", () => {
    expect(sql).toContain("REVOKE ALL ON FUNCTION public.atualizar_situacao_assinaturas() FROM PUBLIC, anon, authenticated;");
    expect(sql).toContain("REVOKE ALL ON FUNCTION public.situacao_assinatura(uuid) FROM PUBLIC, anon;");
    expect(sql).toContain("Acesso restrito ao Admin do Barzzo.");
  });

  it("não cria período novo a partir de evento sem pagamento", () => {
    expect(sql).toContain("Evento sem pagamento nunca cria um novo período");
    expect(sql).not.toContain("SET status_assinatura = 'ativo', atualizado_em");
  });
});

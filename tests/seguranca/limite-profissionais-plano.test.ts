import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const uso = readFileSync(
  resolve(__dirname, "../../supabase/migrations/20261202170000_uso_limite_profissionais.sql"),
  "utf-8"
);

const sql = readFileSync(
  resolve(__dirname, "../../supabase/migrations/20261202160000_limite_profissionais_por_plano.sql"),
  "utf-8"
);

describe("Limite de profissionais por plano (garantido no banco)", () => {
  it("dispara na criação e na reativação de profissional", () => {
    expect(sql).toContain("BEFORE INSERT OR UPDATE OF ativo ON public.profissionais");
    expect(sql).toContain("IF TG_OP = 'UPDATE' AND OLD.ativo IS TRUE");
  });

  it("usa o plano vigente da rede, inclusive o plano escolhido no teste", () => {
    expect(sql).toContain("calcular_situacao_assinatura(NEW.barbearia_id)");
    expect(sql).toContain("v_limite IS NULL");
  });

  it("conta a rede inteira, a mesma pessoa uma vez, e serializa criações simultâneas", () => {
    expect(sql).toContain("COALESCE(b.matriz_id, b.id) = v_raiz");
    expect(sql).toContain("COUNT(DISTINCT COALESCE(pr.usuario_id::text, pr.id::text))");
    expect(sql).toContain("FOR UPDATE");
  });

  it("não desativa ninguém acima do limite: só barra quem entra", () => {
    expect(sql).not.toMatch(/UPDATE public\.profissionais\s+SET/);
    expect(sql).toContain("v_total >= v_limite");
  });

  it("a consulta de uso usa a mesma contagem do gatilho e só responde a quem é da barbearia", () => {
    expect(uso).toContain("COUNT(DISTINCT COALESCE(pr.usuario_id::text, pr.id::text))");
    expect(uso).toContain("COALESCE(b.matriz_id, b.id) = v_raiz");
    expect(uso).toContain("FROM public.membros_barbearia m");
    expect(uso).toContain("FROM PUBLIC, anon");
  });
});

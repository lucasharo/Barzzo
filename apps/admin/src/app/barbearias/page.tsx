"use client";

import * as React from "react";
import Link from "next/link";
import {
  Button,
  Card,
  CardContent,
  Input,
  Alert,
  AlertDescription,
  LoadingSpinner,
} from "@barzzo/ui";
import { criarClienteSupabaseBrowser } from "@barzzo/supabase";
import { formatarData, classeStatusBadge, traduzirStatus } from "@barzzo/utilitarios";
import { Building2, Search, AlertCircle } from "lucide-react";

function textoLocal(b: any) {
  const local = [b.bairro, b.cidade].filter(Boolean).join(", ");
  return local ? `${local}${b.estado ? ` - ${b.estado}` : ""}` : "Não informado";
}

export default function PaginaBarbeariasAdmin() {
  const [carregando, setCarregando] = React.useState(true);
  const [barbearias, setBarbearias] = React.useState<any[]>([]);
  const [busca, setBusca] = React.useState("");
  const [erro, setErro] = React.useState<string | null>(null);

  React.useEffect(() => {
    (async () => {
      try {
        setCarregando(true);
        setErro(null);
        const supabase = criarClienteSupabaseBrowser("admin");
        const { data, error } = await supabase
          .from("barbearias")
          .select("*")
          .order("criado_em", { ascending: false });
        if (error) throw error;
        setBarbearias(data || []);
      } catch {
        setErro("Falha ao carregar lista de estabelecimentos.");
      } finally {
        setCarregando(false);
      }
    })();
  }, []);

  // Uma linha por rede: a matriz (ou barbearia independente) com a contagem de filiais.
  // As filiais são vistas e gerenciadas dentro da tela da matriz.
  const redes = React.useMemo(() => {
    const ids = new Set(barbearias.map((b) => b.id));
    const filiaisPorMatriz = new Map<string, any[]>();
    const matrizes: any[] = [];
    for (const b of barbearias) {
      if (b.matriz_id && ids.has(b.matriz_id)) {
        const lista = filiaisPorMatriz.get(b.matriz_id) ?? [];
        lista.push(b);
        filiaisPorMatriz.set(b.matriz_id, lista);
      } else {
        matrizes.push(b);
      }
    }
    return matrizes.map((matriz) => ({
      matriz,
      filiais: filiaisPorMatriz.get(matriz.id) ?? [],
    }));
  }, [barbearias]);

  const termo = busca.toLowerCase();
  const corresponde = (b: any) =>
    (b.nome || "").toLowerCase().includes(termo) ||
    (b.slug || "").toLowerCase().includes(termo) ||
    (b.cidade || "").toLowerCase().includes(termo) ||
    (b.bairro || "").toLowerCase().includes(termo);

  // Se qualquer unidade da rede bater com a busca, a rede aparece.
  const redesFiltradas = redes.filter(
    ({ matriz, filiais }) => corresponde(matriz) || filiais.some(corresponde)
  );

  return (
    <div className="flex flex-col gap-8 pb-12">
      {erro && (
        <Alert variante="erro">
          <AlertCircle className="h-4 w-4" />
          <AlertDescription>{erro}</AlertDescription>
        </Alert>
      )}

      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl md:text-3xl font-extrabold tracking-tight">Gestão de Barbearias</h1>
          <p className="text-sm opacity-70 mt-1">
            Abra uma barbearia para gerenciar assinatura, trial, suspensão e as filiais da rede.
          </p>
        </div>

        <div className="relative w-full md:w-72">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 opacity-50" />
          <Input
            placeholder="Buscar por nome, slug ou cidade..."
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
            className="pl-9 text-xs min-h-[44px]"
          />
        </div>
      </div>

      <Card className="border border-neutral-200/80 dark:border-neutral-800 shadow-sm">
        <CardContent className="p-0">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs sm:text-sm">
              <thead className="bg-neutral-50 dark:bg-neutral-900 border-b border-neutral-200 dark:border-neutral-800 text-xs font-semibold opacity-70">
                <tr>
                  <th className="p-4">Barbearia</th>
                  <th className="p-4">Cidade / UF</th>
                  <th className="p-4">Status</th>
                  <th className="p-4">Vencimento Trial</th>
                  <th className="p-4 text-right">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-200 dark:divide-neutral-800">
                {carregando ? (
                  <tr>
                    <td colSpan={5} className="p-12 text-center">
                      <LoadingSpinner tamanho="md" className="text-[#B45A2B] mx-auto mb-2" />
                      <span className="text-xs opacity-60">Carregando estabelecimentos...</span>
                    </td>
                  </tr>
                ) : redesFiltradas.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="p-12 text-center opacity-60">
                      Nenhuma barbearia encontrada.
                    </td>
                  </tr>
                ) : (
                  redesFiltradas.map(({ matriz: b, filiais }) => (
                    <tr key={b.id} className="hover:bg-neutral-500/5">
                      <td className="p-4">
                        <strong className="block font-bold">{b.nome}</strong>
                        <span className="text-xs opacity-50 font-mono">slug: {b.slug}</span>
                        {filiais.length > 0 && (
                          <span className="mt-1 flex items-center gap-1 text-[11px] font-semibold text-[#B45A2B]">
                            <Building2 className="h-3 w-3" />
                            Rede · matriz + {filiais.length} {filiais.length === 1 ? "filial" : "filiais"}
                          </span>
                        )}
                      </td>
                      <td className="p-4 opacity-75">{textoLocal(b)}</td>
                      <td className="p-4">
                        <span
                          className={`text-[11px] font-bold px-2 py-0.5 rounded-full uppercase ${classeStatusBadge(b.status_assinatura)}`}
                        >
                          {traduzirStatus(b.status_assinatura)}
                        </span>
                      </td>
                      <td className="p-4 opacity-75">{formatarData(b.trial_fim)}</td>
                      <td className="p-4 text-right">
                        <Link href={`/barbearias/${b.id}`}>
                          <Button variante="secundario" tamanho="sm" className="text-xs min-h-[36px]">
                            Gerenciar
                          </Button>
                        </Link>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

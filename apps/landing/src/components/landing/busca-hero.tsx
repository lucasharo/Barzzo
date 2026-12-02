"use client";

import * as React from "react";
import { MapPin } from "lucide-react";
import { buscarSugestoesEndereco, type SugestaoEndereco } from "@barzzo/utilitarios";
import { resolverUrlApp } from "../../lib/urls-apps";

/**
 * Busca do topo: pede o ENDEREÇO da pessoa, com autocomplete (o mesmo serviço do app Cliente:
 * ViaCEP + OpenStreetMap). Ao buscar, leva o endereço para a listagem do app Cliente do mesmo ambiente.
 */
export function BuscaHero() {
  const [endereco, setEndereco] = React.useState("");
  const [sugestoes, setSugestoes] = React.useState<SugestaoEndereco[]>([]);
  const [buscando, setBuscando] = React.useState(false);
  const [aberto, setAberto] = React.useState(false);
  const [ativo, setAtivo] = React.useState(-1);
  // Evita reabrir a lista (e buscar de novo) logo depois de escolher uma sugestão.
  const escolhido = React.useRef<string | null>(null);
  const idLista = React.useId();

  // Autocomplete com atraso de 300 ms, igual ao app Cliente.
  React.useEffect(() => {
    const texto = endereco.trim();
    if (texto.length < 3 || escolhido.current === texto) {
      setSugestoes([]);
      setBuscando(false);
      return;
    }

    let cancelado = false;
    setBuscando(true);
    const timer = setTimeout(async () => {
      try {
        const resultados = await buscarSugestoesEndereco(texto, 5);
        if (!cancelado) setSugestoes(resultados);
      } catch {
        if (!cancelado) setSugestoes([]);
      } finally {
        if (!cancelado) setBuscando(false);
      }
    }, 300);

    return () => {
      cancelado = true;
      clearTimeout(timer);
    };
  }, [endereco]);

  function escolher(s: SugestaoEndereco) {
    const texto = s.enderecoCompleto || s.titulo;
    escolhido.current = texto;
    setEndereco(texto);
    setSugestoes([]);
    setAberto(false);
    setAtivo(-1);
  }

  function ir(enderecoFinal: string) {
    const base = resolverUrlApp("cliente", window.location.hostname, window.location.protocol);
    const params = new URLSearchParams();
    if (enderecoFinal.trim()) params.set("localidade", enderecoFinal.trim());
    const query = params.toString();
    window.location.href = `${base}/${query ? `?${query}` : ""}`;
  }

  function aoEnviar(e: React.FormEvent) {
    e.preventDefault();
    if (aberto && ativo >= 0 && sugestoes[ativo]) {
      const s = sugestoes[ativo];
      ir(s.enderecoCompleto || s.titulo);
      return;
    }
    ir(endereco);
  }

  function aoTeclar(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === "ArrowDown" && sugestoes.length > 0) {
      e.preventDefault();
      setAberto(true);
      setAtivo((i) => (i + 1) % sugestoes.length);
    } else if (e.key === "ArrowUp" && sugestoes.length > 0) {
      e.preventDefault();
      setAtivo((i) => (i <= 0 ? sugestoes.length - 1 : i - 1));
    } else if (e.key === "Escape") {
      setAberto(false);
      setAtivo(-1);
    }
  }

  const mostrarLista = aberto && (buscando || sugestoes.length > 0);

  return (
    <form className="busca" onSubmit={aoEnviar} role="search">
      <label>
        <MapPin aria-hidden="true" />
        <input
          value={endereco}
          onChange={(e) => {
            escolhido.current = null;
            setEndereco(e.target.value);
            setAberto(true);
            setAtivo(-1);
          }}
          onFocus={() => {
            if (endereco.trim().length >= 3) setAberto(true);
          }}
          onBlur={() => setAberto(false)}
          onKeyDown={aoTeclar}
          placeholder="Seu endereço ou CEP"
          aria-label="Seu endereço"
          autoComplete="off"
          role="combobox"
          aria-expanded={mostrarLista}
          aria-controls={idLista}
          aria-autocomplete="list"
          aria-activedescendant={ativo >= 0 ? `${idLista}-${ativo}` : undefined}
        />
      </label>

      <button type="submit" className="btn btn-principal">
        Buscar
      </button>

      {mostrarLista && (
        <div className="busca-sugestoes" role="listbox" id={idLista}>
          {buscando && <div className="busca-status">Buscando endereços no Brasil...</div>}
          {sugestoes.map((s, i) => (
            <button
              key={s.id}
              id={`${idLista}-${i}`}
              type="button"
              role="option"
              aria-selected={i === ativo}
              className={`busca-opcao${i === ativo ? " ativa" : ""}`}
              // onMouseDown (e não onClick) para escolher antes de o campo perder o foco.
              onMouseDown={(e) => {
                e.preventDefault();
                escolher(s);
              }}
              onMouseEnter={() => setAtivo(i)}
            >
              <MapPin aria-hidden="true" />
              <span>
                <strong>{s.titulo}</strong>
                <small>{s.subtitulo}</small>
              </span>
            </button>
          ))}
        </div>
      )}
    </form>
  );
}

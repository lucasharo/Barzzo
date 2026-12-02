"use client";

import * as React from "react";

/**
 * Animação de entrada ao rolar. O conteúdo já vem visível do servidor (bom para SEO e sem JS);
 * ao montar, os blocos `.rev` abaixo da dobra ficam ocultos e aparecem quando entram na tela.
 */
export function Revelar() {
  React.useEffect(() => {
    const reduzir = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduzir) return;

    const elementos = Array.from(document.querySelectorAll<HTMLElement>(".rev"));
    const io = new IntersectionObserver(
      (entradas) => {
        for (const e of entradas) {
          if (e.isIntersecting) {
            e.target.classList.add("vis");
            io.unobserve(e.target);
          }
        }
      },
      { threshold: 0.12 }
    );

    for (const el of elementos) {
      const jaVisivel = el.getBoundingClientRect().top < window.innerHeight * 0.9;
      if (jaVisivel) continue;
      el.classList.add("pre");
      io.observe(el);
    }
    return () => io.disconnect();
  }, []);

  return null;
}

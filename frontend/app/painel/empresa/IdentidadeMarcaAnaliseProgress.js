"use client";

import { useEffect, useRef, useState } from "react";

/**
 * @typedef {'foto' | 'upload' | 'site'} AnaliseFase
 * @typedef {{
 *   fotoTotal: number,
 *   fotoConcluidas: number,
 *   fotoAtual: number,
 *   fase: AnaliseFase,
 *   incluiSite: boolean,
 *   etapa?: string | null,
 *   pct?: number | null,
 * }} AnaliseProgresso
 */

const PCT_TRABALHO = 88;

function clamp(n, min, max) {
  return Math.min(max, Math.max(min, n));
}

/**
 * @param {string | null | undefined} etapa
 * @param {AnaliseProgresso | null | undefined} progress
 */
function rotuloEtapa(etapa, progress) {
  const e = String(etapa || "").trim();
  const total = Math.max(1, Number(progress?.fotoTotal) || 1);
  const atual = clamp(Number(progress?.fotoAtual) || 1, 1, total);
  if (e === "extraindo_cores") return "Extraindo cores…";
  if (e === "preparando_imagens") return `Preparando imagens (${atual}/${total})…`;
  if (e === "lendo_imagens") return `Lendo as imagens com a IA (${atual}/${total})…`;
  if (e === "lote_ok") return `Lote concluído (${atual}/${total})…`;
  if (e === "identificando_layouts" || e === "entendendo_estilo") return "Entendendo o estilo…";
  if (e === "pronto") return "Finalizando…";
  if (progress?.fase === "site") return "Lendo o site da empresa…";
  if (progress?.fase === "upload") return `Enviando foto ${atual} de ${total}…`;
  return `Analisando (${atual}/${total})…`;
}

/**
 * Faixa de % coerente com o passo real (inclui pct do job).
 * @param {AnaliseProgresso | null | undefined} progress
 * @param {boolean} finishing
 */
function calcularFaixa(progress, finishing) {
  if (finishing) {
    return { piso: 94, teto: 100, rotulo: "Finalizando…" };
  }

  const pctHint = Number(progress?.pct);
  if (Number.isFinite(pctHint) && pctHint > 0) {
    const piso = clamp(pctHint - 2, 4, 94);
    // Folga para a barra andar durante o call longo da IA
    const teto = clamp(pctHint + 12, piso + 4, 96);
    return { piso, teto, rotulo: rotuloEtapa(progress?.etapa, progress) };
  }

  if (!progress?.fotoTotal) {
    return { piso: 6, teto: 18, rotulo: "Iniciando análise…" };
  }

  const { fotoTotal, fotoConcluidas, fotoAtual, fase, incluiSite } = progress;
  const passosTotais = fotoTotal + (incluiSite ? 1 : 0);
  const concluidos = clamp(fotoConcluidas, 0, fotoTotal);

  if (fase === "site") {
    const piso = (fotoTotal / passosTotais) * PCT_TRABALHO;
    return {
      piso: Math.max(piso - 2, 12),
      teto: 96,
      rotulo: "Lendo o site da empresa…",
    };
  }

  const passoIdx = clamp(fotoAtual, 1, fotoTotal);
  const piso = (concluidos / passosTotais) * PCT_TRABALHO + 4;
  const avancoNoPasso = fase === "upload" ? 0.35 : 0.7;
  const teto = ((concluidos + avancoNoPasso) / passosTotais) * PCT_TRABALHO + 4;

  return {
    piso: clamp(piso, 4, 90),
    teto: clamp(Math.max(teto, piso + 8), piso + 4, 96),
    rotulo: rotuloEtapa(progress?.etapa, progress) || `Analisando foto ${passoIdx} de ${fotoTotal}…`,
  };
}

/**
 * Barra de progresso: ancorada nos passos reais, com animação suave entre marcos.
 * @param {{
 *   ativo: boolean,
 *   progress?: AnaliseProgresso | null,
 *   finishing?: boolean,
 *   onCancel?: (() => void) | null,
 *   resetKey?: string | number | null,
 * }} props
 */
export default function IdentidadeMarcaAnaliseProgress({
  ativo,
  progress,
  finishing = false,
  onCancel = null,
  resetKey = null,
}) {
  const [displayPct, setDisplayPct] = useState(8);
  const faixaRef = useRef({ piso: 8, teto: 18 });

  useEffect(() => {
    faixaRef.current = calcularFaixa(progress, finishing);
  }, [progress, finishing]);

  useEffect(() => {
    setDisplayPct(8);
  }, [resetKey]);

  useEffect(() => {
    if (!ativo) {
      setDisplayPct(8);
      return;
    }

    let frame = 0;
    const tick = () => {
      const { piso, teto } = faixaRef.current;
      setDisplayPct((atual) => {
        if (finishing) {
          if (atual >= 99.5) return 100;
          return atual + Math.max(0.8, (100 - atual) * 0.22);
        }
        if (atual < piso) return Math.min(piso, atual + 1.6);
        if (atual >= teto - 0.35) {
          // Creep lento até o teto (não trava em 19% enquanto a IA pensa)
          return Math.min(teto, atual + 0.04);
        }
        const falta = teto - atual;
        return atual + Math.max(0.18, falta * 0.06);
      });
      frame = window.requestAnimationFrame(tick);
    };
    frame = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(frame);
  }, [ativo, finishing, resetKey]);

  if (!ativo && !finishing) return null;

  const { rotulo } = calcularFaixa(progress, finishing);
  const pctShown = Math.round(clamp(displayPct, 0, 100));

  return (
    <div
      className="rounded-xl border border-accent/35 bg-accent-muted/40 p-4"
      role="status"
      aria-live="polite"
      aria-busy="true"
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-sm font-medium text-foreground">Análise em andamento</p>
          <p className="mt-0.5 text-xs text-muted-foreground">{rotulo}</p>
        </div>
        <div className="flex items-center gap-2">
          <p className="text-lg font-semibold tabular-nums text-foreground">{pctShown}%</p>
          {onCancel && !finishing ? (
            <button
              type="button"
              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-muted-foreground transition hover:bg-muted hover:text-foreground"
              onClick={onCancel}
              aria-label="Cancelar análise e reiniciar"
              title="Cancelar e reiniciar"
            >
              <span aria-hidden className="text-lg leading-none">
                ×
              </span>
            </button>
          ) : null}
        </div>
      </div>

      <div
        className="mt-3 h-2.5 overflow-hidden rounded-full bg-muted"
        role="progressbar"
        aria-valuenow={pctShown}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuetext={rotulo}
      >
        <div
          className="h-full rounded-full bg-accent transition-[width] duration-300 ease-out"
          style={{ width: `${pctShown}%` }}
        />
      </div>
    </div>
  );
}

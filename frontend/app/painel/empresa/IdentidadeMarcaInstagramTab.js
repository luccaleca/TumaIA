"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  fetchIdentidadeAnaliseJob,
  importarInstagramIdentidade,
  mergeIdentidadeAposReanalise,
  MAX_FOTOS_IDENTIDADE,
  startIdentidadeAnaliseJob,
} from "../../../lib/identidadeMarcaUi";
import { toUserMessage } from "../../../lib/userMessages";
import IdentidadeMarcaAnaliseProgress from "./IdentidadeMarcaAnaliseProgress";
import ConfirmModal from "../../components/ConfirmModal";

const BTN_PRIMARIO =
  "rounded-lg bg-accent px-4 py-2 text-sm font-medium text-accent-foreground transition disabled:opacity-60 enabled:hover:scale-[1.02] enabled:active:scale-[0.98]";

const ETAPAS_ANALISE = [
  { id: "lendo_imagens", label: "Lendo as imagens" },
  { id: "extraindo_cores", label: "Extraindo cores" },
  { id: "entendendo_estilo", label: "Entendendo o estilo" },
  { id: "pronto", label: "Pronto" },
];

/**
 * Passos 1–2: buscar posts e analisar.
 * @param {{
 *   empresaId: string,
 *   canEdit: boolean,
 *   dados: Record<string, unknown>,
 *   lockedFields: Set<string>,
 *   step: 1 | 2 | 3,
 *   onStepChange: (s: 1 | 2 | 3) => void,
 *   onApplyResultado: (dados: Record<string, unknown>, meta: { postsBase: Array<{ id_temp: string, thumb_url: string | null }> }) => void,
 *   onMsg: (text: string, kind: 'ok' | 'err') => void,
 *   hasManualEdits: boolean,
 *   hasSavedBrand?: boolean,
 * }} props
 */
export default function IdentidadeMarcaInstagramTab({
  empresaId,
  canEdit,
  dados,
  lockedFields,
  step,
  onStepChange,
  onApplyResultado,
  onMsg,
  hasManualEdits,
  hasSavedBrand = false,
}) {
  const [perfil, setPerfil] = useState("");
  const [username, setUsername] = useState("");
  const [posts, setPosts] = useState(/** @type {Array<{ id_temp: string, thumb_url: string | null, legenda: string }>} */ ([]));
  const [selected, setSelected] = useState(/** @type {string[]} */ ([]));
  const [busyImport, setBusyImport] = useState(false);
  const [batchRunning, setBatchRunning] = useState(false);
  const [etapa, setEtapa] = useState(/** @type {string | null} */ (null));
  const [analiseProgress, setAnaliseProgress] = useState(null);
  const [analiseFinishing, setAnaliseFinishing] = useState(false);
  const [reanaliseOpen, setReanaliseOpen] = useState(false);
  const pendingResultRef = useRef(/** @type {Record<string, unknown> | null} */ (null));
  const pollingRef = useRef(/** @type {ReturnType<typeof setTimeout> | null} */ (null));

  const stopPolling = useCallback(() => {
    if (pollingRef.current) {
      clearTimeout(pollingRef.current);
      pollingRef.current = null;
    }
  }, []);

  useEffect(() => () => stopPolling(), [stopPolling]);

  function mapEtapa(raw) {
    const s = String(raw || "").trim();
    if (s === "extraindo_cores" || s === "identificando_layouts") return s === "extraindo_cores" ? "extraindo_cores" : "entendendo_estilo";
    if (s === "pronto") return "pronto";
    if (s === "lendo_imagens" || s === "baixando" || s === "selecionando") return "lendo_imagens";
    return "lendo_imagens";
  }

  function toggleSelect(id) {
    setSelected((prev) => {
      if (prev.includes(id)) return prev.filter((x) => x !== id);
      if (prev.length >= MAX_FOTOS_IDENTIDADE) {
        return [...prev.slice(1), id];
      }
      return [...prev, id];
    });
  }

  async function onBuscar() {
    if (!empresaId || !canEdit || busyImport || batchRunning) return;
    const raw = perfil.trim();
    if (!raw) {
      onMsg("Cole o link ou o @ do Instagram da sua empresa.", "err");
      return;
    }
    setBusyImport(true);
    onMsg("Buscando posts…", "ok");
    try {
      const out = await importarInstagramIdentidade(empresaId, raw);
      setUsername(out.username);
      setPosts(out.posts);
      setSelected(out.sugeridos.slice(0, MAX_FOTOS_IDENTIDADE));
      onMsg(
        out.posts.length
          ? `Encontrei posts de @${out.username}. Confira a seleção e continue.`
          : "Nenhum post encontrado. Confira o @ e tente de novo.",
        out.posts.length ? "ok" : "err",
      );
      if (out.posts.length) onStepChange(1);
    } catch (err) {
      console.error("IdentidadeMarcaInstagramTab.buscar:", err);
      onMsg(toUserMessage(err, "instagram"), "err");
    } finally {
      setBusyImport(false);
    }
  }

  function finishWithResult(resultado) {
    const postsBase = posts.filter((p) => selected.includes(p.id_temp));
    onApplyResultado(resultado, { postsBase });
    onStepChange(3);
    onMsg("Análise concluída. Revise e salve sua marca.", "ok");
  }

  function applyPending(mode) {
    const sug = pendingResultRef.current;
    pendingResultRef.current = null;
    setReanaliseOpen(false);
    if (!sug) return;
    const merged = mergeIdentidadeAposReanalise(dados, sug, {
      mode,
      lockedFields: mode === "manter" ? lockedFields : new Set(),
    });
    finishWithResult(merged);
  }

  async function pollJob(jobIdHint) {
    const job = await fetchIdentidadeAnaliseJob(empresaId);
    if (!job) return;
    const running = job.status === "queued" || job.status === "running";
    const progress = job.progress && typeof job.progress === "object" ? job.progress : null;
    const etapaJob = mapEtapa(progress?.etapa);
    if (running) setEtapa(etapaJob);
    else if (job.status === "completed") setEtapa("pronto");

    setBatchRunning(running);
    setAnaliseProgress(
      running && progress
        ? {
            fotoTotal: Number(progress.fotoTotal) || selected.length || 1,
            fotoConcluidas: Number(progress.fotoConcluidas) || 0,
            fotoAtual: Number(progress.fotoAtual) || 0,
            fase: "foto",
            incluiSite: false,
          }
        : null,
    );

    if (running) {
      stopPolling();
      pollingRef.current = setTimeout(() => {
        void pollJob(jobIdHint);
      }, 2000);
      return;
    }

    stopPolling();
    setAnaliseProgress(null);
    if (job.status === "completed" && job.dados_resultado) {
      setEtapa("pronto");
      setAnaliseFinishing(true);
      setTimeout(() => setAnaliseFinishing(false), 700);
      const sug = job.dados_resultado;
      if (hasManualEdits || lockedFields.size > 0 || hasSavedBrand) {
        pendingResultRef.current = sug;
        setReanaliseOpen(true);
      } else {
        finishWithResult(mergeIdentidadeAposReanalise(dados, sug, { mode: "substituir" }));
      }
      setTimeout(() => setEtapa(null), 1200);
    } else if (job.status === "failed") {
      setEtapa(null);
      onStepChange(1);
      onMsg(toUserMessage(job.error || "A análise não concluiu.", "identidade"), "err");
    }
  }

  async function onAnalisar() {
    if (!empresaId || !canEdit || batchRunning || busyImport) return;
    if (selected.length < 1) {
      onMsg(`Selecione até ${MAX_FOTOS_IDENTIDADE} posts para analisar.`, "err");
      return;
    }
    const legendas = posts
      .filter((p) => selected.includes(p.id_temp))
      .map((p) => String(p.legenda || "").trim())
      .filter(Boolean)
      .join("\n---\n");

    setBatchRunning(true);
    setEtapa("lendo_imagens");
    onStepChange(2);
    onMsg("Analisando a marca…", "ok");
    try {
      const ids = selected.slice(0, MAX_FOTOS_IDENTIDADE);
      const job = await startIdentidadeAnaliseJob(empresaId, {
        temp_ids: ids,
        inclui_site: false,
        modo_lote: ids.length >= 2,
        legenda_post: legendas,
        dados_base: dados,
      });
      await pollJob(job?.id_job);
    } catch (err) {
      setBatchRunning(false);
      setEtapa(null);
      onStepChange(1);
      console.error("IdentidadeMarcaInstagramTab.analisar:", err);
      onMsg(toUserMessage(err, "identidade"), "err");
    }
  }

  const etapaIdx = Math.max(
    0,
    ETAPAS_ANALISE.findIndex((e) => e.id === etapa),
  );
  const showEtapas = step === 2 || Boolean(etapa) || batchRunning || analiseFinishing;

  if (step === 3) return null;

  return (
    <div className="space-y-5">
      {step === 1 ? (
        <>
          <div>
            <label className="text-sm font-medium text-foreground" htmlFor="ig-perfil">
              Cole o link ou o @ do Instagram da sua empresa
            </label>
            <div className="mt-2 flex flex-wrap gap-2">
              <input
                id="ig-perfil"
                value={perfil}
                onChange={(e) => setPerfil(e.target.value)}
                disabled={!canEdit || busyImport || batchRunning}
                placeholder="@suaempresa ou instagram.com/suaempresa"
                className="min-w-[220px] flex-1 rounded-lg border border-border bg-surface px-3 py-2 text-sm text-foreground"
              />
              <button
                type="button"
                className={BTN_PRIMARIO}
                disabled={!canEdit || busyImport || batchRunning || !perfil.trim()}
                onClick={() => void onBuscar()}
              >
                {busyImport ? "Buscando…" : "Buscar posts"}
              </button>
            </div>
          </div>

          {posts.length ? (
            <div>
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <p className="text-sm font-medium text-foreground">
                  Posts de @{username}
                </p>
                <p className="text-xs text-muted-foreground">
                  {selected.length} selecionado{selected.length === 1 ? "" : "s"} (até {MAX_FOTOS_IDENTIDADE})
                </p>
              </div>
              <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3 md:grid-cols-5">
                {posts.map((post) => {
                  const on = selected.includes(post.id_temp);
                  return (
                    <li key={post.id_temp}>
                      <button
                        type="button"
                        disabled={!canEdit || batchRunning}
                        onClick={() => toggleSelect(post.id_temp)}
                        className={`relative w-full overflow-hidden rounded-lg border text-left transition ${
                          on ? "border-accent ring-2 ring-accent/40" : "border-border"
                        }`}
                      >
                        <div className="aspect-square bg-muted">
                          {post.thumb_url ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img src={post.thumb_url} alt="" className="h-full w-full object-cover" />
                          ) : null}
                        </div>
                        <span
                          className={`absolute right-1.5 top-1.5 rounded-full px-1.5 py-0.5 text-[10px] font-semibold ${
                            on ? "bg-accent text-accent-foreground" : "bg-black/50 text-white"
                          }`}
                        >
                          {on ? "OK" : "+"}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
              <div className="mt-4">
                <button
                  type="button"
                  className={BTN_PRIMARIO}
                  disabled={!canEdit || batchRunning || busyImport || selected.length < 1}
                  onClick={() => void onAnalisar()}
                >
                  Analisar minha marca
                </button>
              </div>
            </div>
          ) : (
            <p className="rounded-lg border border-dashed border-border bg-muted/20 px-3 py-6 text-center text-sm text-muted-foreground">
              Busque o perfil para ver as miniaturas dos posts.
            </p>
          )}
        </>
      ) : null}

      {showEtapas ? (
        <div className="space-y-3">
          <p className="text-sm font-semibold text-foreground">Analisando sua marca…</p>
          <ol className="space-y-1.5 rounded-xl border border-border bg-surface-elevated/40 p-3">
            {ETAPAS_ANALISE.map((item, idx) => {
              const done = etapa === "pronto" || (etapa && idx < etapaIdx);
              const current = item.id === etapa;
              return (
                <li
                  key={item.id}
                  className={`text-sm ${
                    current
                      ? "font-semibold text-foreground"
                      : done
                        ? "text-accent"
                        : "text-muted-foreground"
                  }`}
                >
                  {done ? "✓ " : current ? "→ " : "· "}
                  {item.label}
                </li>
              );
            })}
          </ol>
          <IdentidadeMarcaAnaliseProgress
            ativo={batchRunning || analiseFinishing}
            progress={analiseProgress}
            finishing={analiseFinishing}
          />
        </div>
      ) : null}

      <ConfirmModal
        open={reanaliseOpen}
        onClose={() => applyPending("manter")}
        title="Manter suas edições?"
        description="Você alterou campos da marca. Quer manter essas edições ou substituir pelo resultado novo da análise?"
        confirmLabel="Substituir"
        cancelLabel="Manter"
        variant="primary"
        onConfirm={() => applyPending("substituir")}
      />
    </div>
  );
}

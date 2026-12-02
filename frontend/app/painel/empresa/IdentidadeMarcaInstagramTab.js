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

const MIN_POSTS = 3;
/** Ponto “completo” na barra (acima disso só aumenta o tempo). */
const FOTOS_COMPLETO = 7;
const SUGERIDOS_DEFAULT = 4;
const ETAPAS_ANALISE = [
  { id: "lendo_imagens", label: "Lendo as imagens" },
  { id: "extraindo_cores", label: "Extraindo cores" },
  { id: "entendendo_estilo", label: "Entendendo o estilo" },
];

/**
 * Estimativa simples: menos fotos = mais rápido; ~7 = mais completo.
 * @param {number} n
 */
function estimativaSelecao(n) {
  const count = Math.max(0, Number(n) || 0);
  const precisaoPct = Math.min(100, Math.round((count / FOTOS_COMPLETO) * 100));
  const secs = count <= 0 ? 0 : Math.round(20 + count * 14);
  let tempoLabel = "~30s";
  if (secs >= 150) tempoLabel = "~3 min";
  else if (secs >= 100) tempoLabel = "~2 min";
  else if (secs >= 70) tempoLabel = "~1–2 min";
  else if (secs >= 50) tempoLabel = "~1 min";
  else if (secs >= 35) tempoLabel = "~45s";
  let qualidade = "rápida";
  if (count >= FOTOS_COMPLETO) qualidade = "mais completa";
  else if (count >= 5) qualidade = "boa";
  else if (count >= MIN_POSTS) qualidade = "ok";
  return { precisaoPct, tempoLabel, qualidade, count };
}

function jobSeenKey(empresaId) {
  return `tumaia-marca-analise-seen:${empresaId}`;
}

function mapEtapa(raw) {
  const s = String(raw || "").trim();
  if (s === "extraindo_cores" || s === "preparando_imagens") return "extraindo_cores";
  if (s === "identificando_layouts" || s === "entendendo_estilo" || s === "pronto") {
    return "entendendo_estilo";
  }
  return "lendo_imagens";
}

/**
 * Fluxo Instagram: buscar → selecionar (mín. 3) → analisar.
 * O job persiste no backend; ao voltar, retoma o polling.
 * @param {{
 *   empresaId: string,
 *   canEdit: boolean,
 *   dados: Record<string, unknown>,
 *   lockedFields: Set<string>,
 *   onApplyResultado: (dados: Record<string, unknown>, meta?: { postsBase?: unknown[], persist?: boolean }) => void | Promise<void>,
 *   onMsg: (text: string, kind: 'ok' | 'err') => void,
 *   hasManualEdits: boolean,
 *   hasSavedBrand?: boolean,
 *   onAnaliseConcluida?: () => void,
 *   onAnaliseAtivaChange?: (ativa: boolean) => void,
 *   onVoltar?: () => void,
 * }} props
 */
export default function IdentidadeMarcaInstagramTab({
  empresaId,
  canEdit,
  dados,
  lockedFields,
  onApplyResultado,
  onMsg,
  hasManualEdits,
  hasSavedBrand = false,
  onAnaliseConcluida,
  onAnaliseAtivaChange,
  onVoltar,
}) {
  const [perfil, setPerfil] = useState("");
  const [username, setUsername] = useState("");
  const [posts, setPosts] = useState(
    /** @type {Array<{ id_temp: string, thumb_url: string | null, legenda: string }>} */ ([]),
  );
  const [selected, setSelected] = useState(/** @type {string[]} */ ([]));
  const [busyImport, setBusyImport] = useState(false);
  const [batchRunning, setBatchRunning] = useState(false);
  const [etapa, setEtapa] = useState(/** @type {string | null} */ (null));
  const [analiseProgress, setAnaliseProgress] = useState(null);
  const [analiseFinishing, setAnaliseFinishing] = useState(false);
  const [reanaliseOpen, setReanaliseOpen] = useState(false);
  const pendingResultRef = useRef(/** @type {Record<string, unknown> | null} */ (null));
  const analiseCtxRef = useRef(/** @type {{ ids: string[], posts: typeof posts } | null} */ (null));
  const pollingRef = useRef(/** @type {ReturnType<typeof setTimeout> | null} */ (null));
  const dadosRef = useRef(dados);
  const lockedRef = useRef(lockedFields);
  const hasManualEditsRef = useRef(hasManualEdits);
  const hasSavedBrandRef = useRef(hasSavedBrand);

  dadosRef.current = dados;
  lockedRef.current = lockedFields;
  hasManualEditsRef.current = hasManualEdits;
  hasSavedBrandRef.current = hasSavedBrand;

  useEffect(() => {
    onAnaliseAtivaChange?.(batchRunning);
  }, [batchRunning, onAnaliseAtivaChange]);

  const stopPolling = useCallback(() => {
    if (pollingRef.current) {
      clearTimeout(pollingRef.current);
      pollingRef.current = null;
    }
  }, []);

  const markJobSeen = useCallback(
    (idJob) => {
      const id = String(idJob || "").trim();
      if (!empresaId || !id || typeof sessionStorage === "undefined") return;
      try {
        sessionStorage.setItem(jobSeenKey(empresaId), id);
      } catch {
        /* ignore */
      }
    },
    [empresaId],
  );

  const isJobSeen = useCallback(
    (idJob) => {
      const id = String(idJob || "").trim();
      if (!empresaId || !id || typeof sessionStorage === "undefined") return false;
      try {
        return sessionStorage.getItem(jobSeenKey(empresaId)) === id;
      } catch {
        return false;
      }
    },
    [empresaId],
  );

  const finishWithResult = useCallback(
    async (resultado, idsOverride, postsOverride, idJob) => {
      const ids = idsOverride || selected;
      const list = Array.isArray(postsOverride) ? postsOverride : posts;
      const postsBase = list.filter((p) => ids.includes(p.id_temp));
      await onApplyResultado(resultado, { postsBase, persist: false });
      if (idJob) markJobSeen(idJob);
      onMsg("Marca analisada. Revise e salve.", "ok");
      onAnaliseConcluida?.();
    },
    [selected, posts, onApplyResultado, onMsg, onAnaliseConcluida, markJobSeen],
  );

  const applyPending = useCallback(
    (mode) => {
      const wrapped = pendingResultRef.current;
      pendingResultRef.current = null;
      setReanaliseOpen(false);
      if (!wrapped || typeof wrapped !== "object") return;
      const payload =
        "resultado" in wrapped
          ? /** @type {{ resultado: Record<string, unknown>, id_job?: string }} */ (wrapped)
          : { resultado: /** @type {Record<string, unknown>} */ (wrapped), id_job: undefined };
      if (!payload.resultado) return;
      const merged = mergeIdentidadeAposReanalise(dadosRef.current, payload.resultado, {
        mode,
        lockedFields: mode === "manter" ? lockedRef.current : new Set(),
      });
      const ctx = analiseCtxRef.current;
      void finishWithResult(merged, ctx?.ids, ctx?.posts, payload.id_job);
    },
    [finishWithResult],
  );

  const handleJobTerminal = useCallback(
    async (job) => {
      if (!job) return;
      if (job.status === "completed" && job.dados_resultado) {
        if (isJobSeen(job.id_job)) return;
        setEtapa("entendendo_estilo");
        setAnaliseFinishing(true);
        setTimeout(() => setAnaliseFinishing(false), 500);
        const sug = job.dados_resultado;
        if (hasManualEditsRef.current || lockedRef.current.size > 0 || hasSavedBrandRef.current) {
          pendingResultRef.current = { resultado: sug, id_job: job.id_job };
          setReanaliseOpen(true);
        } else {
          const ctx = analiseCtxRef.current;
          await finishWithResult(
            mergeIdentidadeAposReanalise(dadosRef.current, sug, { mode: "substituir" }),
            ctx?.ids,
            ctx?.posts,
            job.id_job,
          );
        }
        setTimeout(() => setEtapa(null), 800);
      } else if (job.status === "failed") {
        setEtapa(null);
        setBatchRunning(false);
        onMsg(toUserMessage(job.error || "A análise não concluiu.", "identidade"), "err");
      }
    },
    [finishWithResult, isJobSeen, onMsg],
  );

  const pollJob = useCallback(
    async (jobIdHint) => {
      const job = await fetchIdentidadeAnaliseJob(empresaId);
      if (!job) return;
      const running = job.status === "queued" || job.status === "running";
      const progress = job.progress && typeof job.progress === "object" ? job.progress : null;
      if (running) setEtapa(mapEtapa(progress?.etapa));

      setBatchRunning(running);
      setAnaliseProgress(
        running && progress
          ? {
              fotoTotal: Number(progress.fotoTotal) || selected.length || 1,
              fotoConcluidas: Number(progress.fotoConcluidas) || 0,
              fotoAtual: Number(progress.fotoAtual) || 0,
              fase: "foto",
              incluiSite: false,
              etapa: progress.etapa || null,
              pct: Number.isFinite(Number(progress.pct)) ? Number(progress.pct) : null,
            }
          : null,
      );

      if (running) {
        stopPolling();
        pollingRef.current = setTimeout(() => {
          void pollJob(jobIdHint);
        }, 1200);
        return;
      }

      stopPolling();
      setAnaliseProgress(null);
      await handleJobTerminal(job);
    },
    [empresaId, selected.length, stopPolling, handleJobTerminal],
  );

  // Retoma job ativo ou resultado pronto ao montar (sair da tela não cancela a análise).
  useEffect(() => {
    if (!empresaId) return undefined;
    let cancelled = false;
    (async () => {
      try {
        const job = await fetchIdentidadeAnaliseJob(empresaId);
        if (cancelled || !job) return;
        if (job.status === "queued" || job.status === "running") {
          setBatchRunning(true);
          setEtapa(mapEtapa(job.progress?.etapa));
          onMsg("Análise em andamento — retomando…", "ok");
          await pollJob(job.id_job);
          return;
        }
        if (job.status === "completed" && job.dados_resultado && !isJobSeen(job.id_job)) {
          onMsg("Análise concluída enquanto você estava fora.", "ok");
          await handleJobTerminal(job);
        }
      } catch (err) {
        console.error("IdentidadeMarcaInstagramTab.resume:", err);
      }
    })();
    return () => {
      cancelled = true;
      stopPolling();
    };
    // Só ao montar / trocar empresa — pollJob estável via refs nos dados.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [empresaId]);

  function toggleSelect(id) {
    setSelected((prev) => {
      if (prev.includes(id)) return prev.filter((x) => x !== id);
      if (prev.length >= MAX_FOTOS_IDENTIDADE) {
        onMsg(`Máximo de ${MAX_FOTOS_IDENTIDADE} posts.`, "err");
        return prev;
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
      const sug = out.sugeridos.slice(0, Math.min(SUGERIDOS_DEFAULT, MAX_FOTOS_IDENTIDADE));
      setSelected(sug);
      onMsg(
        out.posts.length
          ? `Encontrei posts de @${out.username}. Escolha pelo menos ${MIN_POSTS}.`
          : "Nenhum post encontrado. Confira o @ e tente de novo.",
        out.posts.length ? "ok" : "err",
      );
    } catch (err) {
      console.error("IdentidadeMarcaInstagramTab.buscar:", err);
      onMsg(toUserMessage(err, "instagram"), "err");
    } finally {
      setBusyImport(false);
    }
  }

  async function onAnalisar() {
    if (!empresaId || !canEdit || batchRunning || busyImport) return;
    if (selected.length < MIN_POSTS) {
      onMsg(`Selecione pelo menos ${MIN_POSTS} posts.`, "err");
      return;
    }
    const ids = selected.slice(0, MAX_FOTOS_IDENTIDADE);
    analiseCtxRef.current = { ids, posts };
    const legendas = posts
      .filter((p) => ids.includes(p.id_temp))
      .map((p) => String(p.legenda || "").trim())
      .filter(Boolean)
      .join("\n---\n");

    setBatchRunning(true);
    setEtapa("lendo_imagens");
    onMsg("Analisando a marca…", "ok");
    try {
      const job = await startIdentidadeAnaliseJob(empresaId, {
        temp_ids: ids,
        inclui_site: false,
        modo_lote: ids.length >= 2,
        legenda_post: legendas,
        dados_base: dados,
      });
      try {
        if (job?.id_job && typeof sessionStorage !== "undefined") {
          sessionStorage.removeItem(jobSeenKey(empresaId));
        }
      } catch {
        /* ignore */
      }
      await pollJob(job?.id_job);
    } catch (err) {
      setBatchRunning(false);
      setEtapa(null);
      console.error("IdentidadeMarcaInstagramTab.analisar:", err);
      onMsg(toUserMessage(err, "identidade"), "err");
    }
  }

  const etapaIdx = Math.max(0, ETAPAS_ANALISE.findIndex((e) => e.id === etapa));
  const analyzing = batchRunning || analiseFinishing;
  const podeAnalisar = selected.length >= MIN_POSTS && !analyzing && !busyImport;
  const estimativa = estimativaSelecao(selected.length);

  return (
    <div className="mx-auto w-full max-w-4xl space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-base font-semibold text-foreground">Analisar pelo Instagram</h3>
          <p className="mt-0.5 text-sm text-muted-foreground">
            Busque o perfil, escolha os posts e a gente monta a marca.
          </p>
        </div>
        {onVoltar ? (
          <button
            type="button"
            className="text-sm text-muted-foreground underline-offset-2 hover:underline"
            onClick={onVoltar}
          >
            Voltar
          </button>
        ) : null}
      </div>

      {!analyzing ? (
        <>
          <div className="flex flex-col gap-2 sm:flex-row">
            <input
              value={perfil}
              onChange={(e) => setPerfil(e.target.value)}
              disabled={!canEdit || busyImport}
              placeholder="@suaempresa ou instagram.com/suaempresa"
              className="min-w-0 flex-1 rounded-lg border border-border bg-surface px-3 py-2.5 text-sm"
              aria-label="Instagram"
            />
            <button
              type="button"
              className={BTN_PRIMARIO}
              disabled={!canEdit || busyImport || !perfil.trim()}
              onClick={() => void onBuscar()}
            >
              {busyImport ? "Buscando…" : "Buscar posts"}
            </button>
          </div>

          {posts.length ? (
            <div>
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <p className="text-sm font-medium text-foreground">Posts de @{username}</p>
                <p className="text-xs text-muted-foreground">
                  {selected.length} selecionada{selected.length === 1 ? "" : "s"}
                  {" · "}mín. {MIN_POSTS}, máx. {MAX_FOTOS_IDENTIDADE}
                </p>
              </div>

              <div className="mb-3 rounded-xl border border-border bg-surface px-3 py-3">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="font-medium text-foreground">
                    Precisão {estimativa.precisaoPct}%
                    {estimativa.count >= MIN_POSTS ? ` · ${estimativa.qualidade}` : ""}
                  </span>
                  <span className="text-muted-foreground">
                    {estimativa.count < MIN_POSTS
                      ? `Selecione pelo menos ${MIN_POSTS}`
                      : `Demora ${estimativa.tempoLabel}`}
                  </span>
                </div>
                <div
                  className="mt-2 h-2 overflow-hidden rounded-full bg-muted"
                  role="progressbar"
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={estimativa.precisaoPct}
                  aria-label="Precisão da análise"
                >
                  <div
                    className="h-full rounded-full bg-accent transition-[width] duration-300 ease-out"
                    style={{ width: `${estimativa.precisaoPct}%` }}
                  />
                </div>
                <p className="mt-2 text-[11px] leading-snug text-muted-foreground">
                  3 fotos = mais rápido, menos completo. {FOTOS_COMPLETO} fotos = mais completo, demora
                  mais. Sugerimos {SUGERIDOS_DEFAULT}.
                </p>
              </div>

              <ul className="grid grid-cols-3 gap-2 sm:grid-cols-4 md:grid-cols-6">
                {posts.map((post) => {
                  const on = selected.includes(post.id_temp);
                  return (
                    <li key={post.id_temp}>
                      <button
                        type="button"
                        disabled={!canEdit}
                        onClick={() => toggleSelect(post.id_temp)}
                        className={`relative w-full overflow-hidden rounded-lg border ${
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
                          className={`absolute right-1 top-1 rounded-full px-1.5 py-0.5 text-[10px] font-semibold ${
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
              <button
                type="button"
                className={`${BTN_PRIMARIO} mt-4`}
                disabled={!canEdit || !podeAnalisar}
                onClick={() => void onAnalisar()}
              >
                Analisar
                {podeAnalisar ? ` · ${estimativa.tempoLabel}` : ""}
              </button>
            </div>
          ) : (
            <p className="rounded-lg border border-dashed border-border bg-muted/20 px-3 py-8 text-center text-sm text-muted-foreground">
              Busque o perfil para ver as miniaturas.
            </p>
          )}
        </>
      ) : (
        <div className="space-y-3 rounded-xl border border-border bg-surface p-5">
          <p className="text-sm font-semibold text-foreground">Analisando sua marca…</p>
          <ol className="space-y-2">
            {ETAPAS_ANALISE.map((item, idx) => {
              const done = Boolean(etapa && idx < etapaIdx);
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
      )}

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

"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  MAX_FOTOS_IDENTIDADE,
  calcCompletudeLocal,
  cancelIdentidadeAnaliseJob,
  fetchIdentidadeAnaliseJob,
  limparFotosAnaliseIdentidade,
  startIdentidadeAnaliseJob,
  temConteudoIdentidade,
  uploadImagemIdentidade,
} from "../../../lib/identidadeMarcaUi";
import IdentidadeMarcaAnaliseProgress from "./IdentidadeMarcaAnaliseProgress";
import IdentidadeMarcaResultado from "./IdentidadeMarcaResultado";

const BTN_PRIMARIO =
  "rounded-lg bg-accent px-4 py-2 text-sm font-medium text-accent-foreground transition disabled:opacity-60 enabled:hover:scale-[1.02] enabled:active:scale-[0.98]";

/**
 * @typedef {'pending' | 'uploading' | 'analyzing' | 'done' | 'error'} FotoStatus
 * @typedef {{
 *   clientId: string,
 *   nome: string,
 *   previewUrl?: string | null,
 *   status: FotoStatus,
 *   error?: string,
 *   revokeOnUnmount?: boolean,
 *   removable?: boolean,
 * }} FotoFilaItem
 */

function newClientId() {
  return `f-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

function statusLabel(status, error) {
  if (status === "uploading") return "Enviando…";
  if (status === "analyzing") return "Tuma analisando…";
  if (status === "done") return "Analisada";
  if (status === "error") return error || "Falhou";
  return "Aguardando análise";
}

const FOTOS_ANALISE_ACCEPT =
  "image/png,image/jpeg,image/jpg,image/webp,.png,.jpg,.jpeg,.webp";

const FOTOS_ANALISE_MIME = new Set(["image/png", "image/jpeg", "image/jpg", "image/webp"]);

function isImageFile(file) {
  const mime = String(file?.type || "").toLowerCase();
  if (FOTOS_ANALISE_MIME.has(mime)) return true;
  const nome = String(file?.name || "").toLowerCase();
  return /\.(png|jpe?g|webp)$/.test(nome);
}

/** Windows/Explorer às vezes entrega type vazio no drop — lê files e items. */
function filesFromDataTransfer(dataTransfer) {
  if (!dataTransfer) return [];
  const fromFiles = Array.from(dataTransfer.files || []);
  if (fromFiles.length) return fromFiles;
  const fromItems = [];
  const items = dataTransfer.items;
  if (!items) return fromItems;
  for (let i = 0; i < items.length; i += 1) {
    const item = items[i];
    if (item?.kind !== "file") continue;
    const file = item.getAsFile?.();
    if (file) fromItems.push(file);
  }
  return fromItems;
}

function dismissedJobsStorageKey(empresaId) {
  return `tuma_identidade_fila_dismissed:${String(empresaId || "").trim()}`;
}

function loadDismissedJobIds(empresaId) {
  if (typeof window === "undefined" || !empresaId) return new Set();
  try {
    const raw = localStorage.getItem(dismissedJobsStorageKey(empresaId));
    const list = raw ? JSON.parse(raw) : [];
    return new Set(Array.isArray(list) ? list.map(String) : []);
  } catch {
    return new Set();
  }
}

function persistDismissedJobIds(empresaId, ids) {
  if (typeof window === "undefined" || !empresaId) return;
  try {
    localStorage.setItem(dismissedJobsStorageKey(empresaId), JSON.stringify([...ids]));
  } catch {
    /* ignore */
  }
}

function markJobFilaDismissed(empresaId, jobId) {
  const id = String(jobId || "").trim();
  if (!empresaId || !id) return;
  const set = loadDismissedJobIds(empresaId);
  set.add(id);
  persistDismissedJobIds(empresaId, set);
}

function isJobFilaDismissed(empresaId, jobId) {
  const id = String(jobId || "").trim();
  if (!id) return false;
  return loadDismissedJobIds(empresaId).has(id);
}

function mapJobItemToFila(item, idx) {
  const status =
    item?.status === "uploading" ||
    item?.status === "analyzing" ||
    item?.status === "done" ||
    item?.status === "error"
      ? item.status
      : "pending";
  return {
    clientId: String(item?.id_midia ?? `job-${idx}`),
    nome: String(item?.nome ?? `Imagem ${idx + 1}`).trim() || `Imagem ${idx + 1}`,
    previewUrl: String(item?.preview_url ?? "").trim() || null,
    status,
    error: String(item?.error ?? "").trim() || undefined,
    revokeOnUnmount: false,
    // Erros/resultados do job precisam poder sair da fila (X).
    removable: status === "error" || status === "done" || status === "pending",
  };
}

/**
 * @param {{
 *   empresaId: string,
 *   canEdit: boolean,
 *   dados: Record<string, string>,
 *   setDados: (fn: (prev: Record<string, string>) => Record<string, string>) => void,
 *   onFieldChange: (key: string, value: string) => void,
 *   completude: { percentual?: number, pronto_para_imagem?: boolean } | null,
 *   setCompletude: (c: ReturnType<typeof calcCompletudeLocal>) => void,
 *   onMsg: (text: string, kind: 'ok' | 'err') => void,
 *   temConteudoInicial?: boolean,
 *   siteEmpresa?: string,
 * }} props
 */
export default function IdentidadeMarcaFotosTab({
  empresaId,
  canEdit,
  siteEmpresa = "",
  dados,
  setDados,
  onFieldChange,
  completude,
  setCompletude,
  onMsg,
  temConteudoInicial = false,
}) {
  const fileRef = useRef(null);
  const filaRef = useRef(/** @type {FotoFilaItem[]} */ ([]));
  const pendingFilesRef = useRef(/** @type {Map<string, File>} */ (new Map()));
  const pollingRef = useRef(/** @type {ReturnType<typeof setTimeout> | null} */ (null));
  const notifiedJobRef = useRef("");
  const ignoreJobFilaRef = useRef(false);
  const lastJobIdRef = useRef(/** @type {string | null} */ (null));
  /** Só acompanha progresso de job iniciado nesta sessão; incompleto fora disso = do zero. */
  const ownedJobIdRef = useRef(/** @type {string | null} */ (null));
  const cancelInFlightRef = useRef(false);
  const bootstrappedRef = useRef(false);
  const refreshJobRef = useRef(/** @type {(quiet?: boolean) => Promise<unknown>} */ (async () => null));
  const [fila, setFila] = useState(/** @type {FotoFilaItem[]} */ ([]));
  const [batchRunning, setBatchRunning] = useState(false);
  const [analiseProgress, setAnaliseProgress] = useState(
    /** @type {{ fotoTotal: number, fotoConcluidas: number, fotoAtual: number, fase: 'foto' | 'upload' | 'site', incluiSite: boolean } | null} */ (
      null
    ),
  );
  const [analiseFinishing, setAnaliseFinishing] = useState(false);
  const [progressResetKey, setProgressResetKey] = useState(0);
  const [zoneHover, setZoneHover] = useState(false);
  const dragDepthRef = useRef(0);
  const [temResultado, setTemResultado] = useState(temConteudoInicial);

  const stopPolling = useCallback(() => {
    if (pollingRef.current) {
      clearTimeout(pollingRef.current);
      pollingRef.current = null;
    }
  }, []);

  const keepOnlyLocalPendingFila = useCallback(() => {
    setFila((prev) => {
      for (const item of prev) {
        if (!pendingFilesRef.current.has(item.clientId)) {
          if (item?.revokeOnUnmount && item.previewUrl?.startsWith("blob:")) {
            URL.revokeObjectURL(item.previewUrl);
          }
        }
      }
      return prev.filter((item) => pendingFilesRef.current.has(item.clientId));
    });
  }, []);

  const discardIncompleteAnalise = useCallback(
    async (message) => {
      stopPolling();
      setBatchRunning(false);
      setAnaliseProgress(null);
      setAnaliseFinishing(false);
      ownedJobIdRef.current = null;
      ignoreJobFilaRef.current = true;
      if (lastJobIdRef.current) {
        markJobFilaDismissed(empresaId, lastJobIdRef.current);
      }
      keepOnlyLocalPendingFila();
      if (!cancelInFlightRef.current) {
        cancelInFlightRef.current = true;
        try {
          await cancelIdentidadeAnaliseJob(empresaId);
        } catch {
          /* UI já limpa */
        } finally {
          cancelInFlightRef.current = false;
        }
      }
      if (message) onMsg(message, "err");
    },
    [empresaId, keepOnlyLocalPendingFila, onMsg, stopPolling],
  );

  const applyJobSnapshot = useCallback(
    async (job, notifyTerminal = false) => {
      if (!job || typeof job !== "object") {
        setBatchRunning(false);
        setAnaliseProgress(null);
        stopPolling();
        return;
      }

      const status = String(job.status || "").trim();
      const running = status === "queued" || status === "running";
      const completed = status === "completed";
      const progress = job.progress && typeof job.progress === "object" ? job.progress : null;
      const items = Array.isArray(progress?.items) ? progress.items.map(mapJobItemToFila) : [];
      const jobId = String(job.id_job || "").trim() || null;
      lastJobIdRef.current = jobId;
      const owned = Boolean(jobId && ownedJobIdRef.current && ownedJobIdRef.current === jobId);
      const dismissed = jobId ? isJobFilaDismissed(empresaId, jobId) : false;

      // Incompleto e não é o job desta sessão → desconsidera e pede do zero.
      if (!completed && !owned) {
        if (running || status === "failed") {
          await discardIncompleteAnalise(
            "A análise anterior não chegou a 100%. Desconsiderei tudo — envie as fotos e analise do zero.",
          );
        } else {
          stopPolling();
          setBatchRunning(false);
          setAnaliseProgress(null);
          setAnaliseFinishing(false);
          keepOnlyLocalPendingFila();
        }
        return;
      }

      if (running && (dismissed || ignoreJobFilaRef.current)) {
        await discardIncompleteAnalise(
          "Análise cancelada. Envie as fotos e analise do zero.",
        );
        return;
      }

      if (running) {
        setFila(items);
        setBatchRunning(true);
        setAnaliseFinishing(false);
        setAnaliseProgress(
          progress
            ? {
                fotoTotal: Number(progress.fotoTotal) || items.length,
                fotoConcluidas: Number(progress.fotoConcluidas) || 0,
                fotoAtual: Number(progress.fotoAtual) || 0,
                fase: progress.fase === "site" ? "site" : progress.fase === "upload" ? "upload" : "foto",
                incluiSite: progress.incluiSite === true,
              }
            : null,
        );
        stopPolling();
        pollingRef.current = setTimeout(() => {
          void refreshJobRef.current(true);
        }, 2500);
        return;
      }

      stopPolling();
      setBatchRunning(false);
      setAnaliseProgress(null);
      keepOnlyLocalPendingFila();

      if (completed && job.dados_resultado) {
        setDados(() => job.dados_resultado);
        setCompletude(job.completude || calcCompletudeLocal(job.dados_resultado));
        setTemResultado(true);
        if (notifyTerminal) {
          const terminalKey = `${jobId || "none"}:completed`;
          if (notifiedJobRef.current !== terminalKey) {
            notifiedJobRef.current = terminalKey;
            setAnaliseFinishing(true);
            setTimeout(() => setAnaliseFinishing(false), 700);
            onMsg(
              job.completude?.pronto_para_imagem
                ? "Análise concluída — revise abaixo e salve a identidade."
                : "Análise concluída. Revise os campos abaixo ou envie mais fotos.",
              "ok",
            );
          }
        }
        return;
      }

      // Falhou / não chegou a 100% nesta sessão.
      ownedJobIdRef.current = null;
      if (jobId) markJobFilaDismissed(empresaId, jobId);
      if (notifyTerminal) {
        const terminalKey = `${jobId || "none"}:${status || "failed"}`;
        if (notifiedJobRef.current !== terminalKey) {
          notifiedJobRef.current = terminalKey;
          onMsg(
            job.error ||
              "A análise não chegou a 100%. Desconsiderei o progresso — envie as fotos e analise do zero.",
            "err",
          );
        }
      }
    },
    [discardIncompleteAnalise, empresaId, keepOnlyLocalPendingFila, onMsg, setCompletude, setDados, stopPolling],
  );

  const refreshJob = useCallback(
    async (quiet = false) => {
      if (!empresaId) return null;
      try {
        const job = await fetchIdentidadeAnaliseJob(empresaId);
        await applyJobSnapshot(job, !quiet);
        return job;
      } catch (err) {
        if (!quiet) {
          onMsg(err instanceof Error ? err.message : "Falha ao consultar análise em andamento.", "err");
        }
        return null;
      }
    },
    [applyJobSnapshot, empresaId, onMsg],
  );
  refreshJobRef.current = refreshJob;

  useEffect(() => {
    if (temConteudoIdentidade(dados)) setTemResultado(true);
  }, [dados]);

  useEffect(() => {
    filaRef.current = fila;
  }, [fila]);

  useEffect(() => {
    return () => {
      stopPolling();
      for (const item of filaRef.current) {
        if (item.revokeOnUnmount && item.previewUrl?.startsWith("blob:")) {
          URL.revokeObjectURL(item.previewUrl);
        }
      }
    };
  }, [stopPolling]);

  useEffect(() => {
    if (!empresaId || bootstrappedRef.current) return;
    bootstrappedRef.current = true;
    void (async () => {
      try {
        const job = await fetchIdentidadeAnaliseJob(empresaId);
        if (!job) return;
        const status = String(job.status || "").trim();
        lastJobIdRef.current = String(job.id_job || "").trim() || null;
        if (status === "completed" && job.dados_resultado) {
          setDados(() => job.dados_resultado);
          setCompletude(job.completude || calcCompletudeLocal(job.dados_resultado));
          setTemResultado(true);
          return;
        }
        if (status === "queued" || status === "running" || status === "failed") {
          await discardIncompleteAnalise(
            "A análise anterior não chegou a 100%. Desconsiderei tudo — envie as fotos e analise do zero.",
          );
        }
      } catch {
        /* silencioso no boot */
      }
    })();
  }, [discardIncompleteAnalise, empresaId, setCompletude, setDados]);

  const pendingCount = fila.filter(
    (f) =>
      f.removable &&
      (f.status === "pending" || f.status === "error") &&
      pendingFilesRef.current.has(f.clientId),
  ).length;
  const canInterpret = canEdit && pendingCount > 0 && !batchRunning;

  const updateFilaItem = useCallback((clientId, patch) => {
    setFila((prev) => prev.map((f) => (f.clientId === clientId ? { ...f, ...patch } : f)));
  }, []);

  const addFiles = useCallback(
    (files) => {
      const list = Array.from(files || []).filter(isImageFile);
      if (!list.length) {
        onMsg("Envie apenas PNG, JPG ou WebP.", "err");
        return;
      }

      setFila((prev) => {
        const existingKeys = new Set();
        for (const item of prev) {
          if (!item.removable) continue;
          const file = pendingFilesRef.current.get(item.clientId);
          if (file) {
            existingKeys.add(`${file.name}|${file.size}|${file.lastModified}`);
          } else {
            existingKeys.add(`${item.nome}|`);
          }
        }

        const unique = [];
        for (const file of list) {
          const key = `${file.name}|${file.size}|${file.lastModified}`;
          if (existingKeys.has(key)) continue;
          existingKeys.add(key);
          unique.push(file);
        }

        if (!unique.length) return prev;

        const localCount = prev.filter((item) => item.removable).length;
        const room = Math.max(0, MAX_FOTOS_IDENTIDADE - localCount);
        const slice = unique.slice(0, room);
        if (slice.length < unique.length || unique.length < list.length) {
          if (slice.length < unique.length) {
            onMsg(`Máximo de ${MAX_FOTOS_IDENTIDADE} fotos por análise — algumas foram ignoradas.`, "err");
          }
        }
        if (!slice.length) return prev;

        const nextItems = slice.map((file) => {
          const clientId = newClientId();
          pendingFilesRef.current.set(clientId, file);
          return {
            clientId,
            nome: file.name,
            previewUrl: URL.createObjectURL(file),
            status: "pending",
            revokeOnUnmount: true,
            removable: true,
          };
        });
        return [...prev, ...nextItems];
      });
    },
    [onMsg],
  );

  function dismissCurrentJobFila() {
    ignoreJobFilaRef.current = true;
    if (lastJobIdRef.current) {
      markJobFilaDismissed(empresaId, lastJobIdRef.current);
    }
  }

  async function cancelAndResetAnalise(showMsg = true) {
    await discardIncompleteAnalise(
      showMsg ? "Análise cancelada. Envie as fotos e analise do zero." : "",
    );
  }

  function removeFromFila(clientId) {
    pendingFilesRef.current.delete(clientId);
    dismissCurrentJobFila();
    setFila((prev) => {
      const item = prev.find((f) => f.clientId === clientId);
      if (item?.revokeOnUnmount && item.previewUrl?.startsWith("blob:")) {
        URL.revokeObjectURL(item.previewUrl);
      }
      return prev.filter((f) => f.clientId !== clientId);
    });
    if (batchRunning) {
      void cancelAndResetAnalise(true);
    }
  }

  function clearFila() {
    dismissCurrentJobFila();
    setFila((prev) => {
      for (const item of prev) {
        pendingFilesRef.current.delete(item.clientId);
        if (item?.revokeOnUnmount && item.previewUrl?.startsWith("blob:")) {
          URL.revokeObjectURL(item.previewUrl);
        }
      }
      return [];
    });
    if (batchRunning) {
      void cancelAndResetAnalise(false);
    }
    onMsg("", "ok");
  }

  async function onInterpretFotos() {
    if (!empresaId || !canEdit || batchRunning) return;

    const toRun = fila.filter((f) => f.removable && (f.status === "pending" || f.status === "error"));
    if (!toRun.length) {
      onMsg("Adicione fotos na fila e toque em Analisar fotos.", "err");
      return;
    }

    // Sempre do zero: cancela incompleto e começa de novo.
    ignoreJobFilaRef.current = false;
    notifiedJobRef.current = "";
    ownedJobIdRef.current = null;
    setProgressResetKey((n) => n + 1);
    setBatchRunning(true);
    setAnaliseFinishing(false);
    setAnaliseProgress({
      fotoTotal: toRun.length,
      fotoConcluidas: 0,
      fotoAtual: 0,
      fase: "upload",
      incluiSite: false,
    });
    onMsg("Enviando fotos e iniciando a análise do zero…", "ok");

    try {
      await cancelIdentidadeAnaliseJob(empresaId).catch(() => {});
      await limparFotosAnaliseIdentidade(empresaId).catch(() => {});

      const uploadedIds = [];
      for (const item of toRun) {
        updateFilaItem(item.clientId, { status: "uploading", error: undefined });
        const file = pendingFilesRef.current.get(item.clientId);
        if (!file) {
          updateFilaItem(item.clientId, { status: "error", error: "Arquivo ausente." });
          continue;
        }
        try {
          const midia = await uploadImagemIdentidade(empresaId, file, "foto");
          uploadedIds.push(String(midia.id_midia));
          updateFilaItem(item.clientId, {
            status: "analyzing",
            error: undefined,
            previewUrl: midia.url_arquivo || item.previewUrl || null,
            revokeOnUnmount: true,
          });
        } catch (err) {
          updateFilaItem(item.clientId, {
            status: "error",
            error: err instanceof Error ? err.message : "Falha ao enviar foto.",
          });
        }
      }

      if (!uploadedIds.length) {
        setBatchRunning(false);
        setAnaliseProgress(null);
        onMsg("Nenhuma foto pôde ser enviada. Tente de novo do zero.", "err");
        return;
      }

      const job = await startIdentidadeAnaliseJob(empresaId, {
        midia_ids: uploadedIds,
        inclui_site: false,
        dados_base: dados,
      });

      const newJobId = String(job?.id_job || "").trim() || null;
      ownedJobIdRef.current = newJobId;
      lastJobIdRef.current = newJobId;

      for (const item of toRun) {
        pendingFilesRef.current.delete(item.clientId);
      }
      setFila((prev) =>
        prev.filter((item) => !toRun.some((candidate) => candidate.clientId === item.clientId && item.removable)),
      );
      await applyJobSnapshot(job, false);
      onMsg("Análise em andamento. Se não chegar a 100%, será preciso analisar do zero.", "ok");
    } catch (err) {
      ownedJobIdRef.current = null;
      setBatchRunning(false);
      setAnaliseProgress(null);
      onMsg(err instanceof Error ? err.message : "Não foi possível iniciar a análise. Tente do zero.", "err");
    }
  }

  return (
    <div className="space-y-5">
      <IdentidadeMarcaAnaliseProgress
        ativo={batchRunning || analiseFinishing}
        progress={analiseProgress}
        finishing={analiseFinishing}
        resetKey={progressResetKey}
        onCancel={canEdit && batchRunning ? () => void cancelAndResetAnalise(true) : null}
      />

      {canEdit ? (
        <>
          <input
            ref={fileRef}
            type="file"
            accept={FOTOS_ANALISE_ACCEPT}
            multiple
            className="sr-only"
            tabIndex={-1}
            onChange={(e) => {
              addFiles(e.target.files);
              e.target.value = "";
            }}
          />
          <div
            className={`rounded-xl border-2 border-dashed p-6 text-center transition-colors ${
              zoneHover ? "border-accent/50 bg-accent-muted/40" : "border-border bg-surface-elevated/40"
            }`}
            onDragEnter={(e) => {
              e.preventDefault();
              e.stopPropagation();
              dragDepthRef.current += 1;
              setZoneHover(true);
            }}
            onDragOver={(e) => {
              e.preventDefault();
              e.stopPropagation();
              if (e.dataTransfer) e.dataTransfer.dropEffect = "copy";
            }}
            onDragLeave={(e) => {
              e.preventDefault();
              e.stopPropagation();
              dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
              if (dragDepthRef.current === 0) setZoneHover(false);
            }}
            onDrop={(e) => {
              e.preventDefault();
              e.stopPropagation();
              dragDepthRef.current = 0;
              setZoneHover(false);
              addFiles(filesFromDataTransfer(e.dataTransfer));
            }}
          >
            <p className="text-sm font-medium text-foreground">Posts e artes da marca</p>
            <p className="mt-1 text-xs text-muted-foreground">
              Envie prints de posts com texto e layout — não só produto. A IA usa isso para cores, frases e jeito
              de postar.
            </p>
            <p className="mt-1 text-xs text-muted-foreground">
              Arraste as fotos para cá e toque em Analisar. Se a análise não terminar, o progresso some e você começa do zero.
            </p>
            <div className="mt-4 flex flex-wrap justify-center gap-2">
              <button
                type="button"
                className={BTN_PRIMARIO}
                disabled={batchRunning}
                onClick={() => fileRef.current?.click()}
              >
                Escolher arquivos
              </button>
            </div>
          </div>
        </>
      ) : null}

      {fila.length > 0 ? (
        <div>
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm font-medium text-foreground">Fila para análise ({fila.length})</p>
            <div className="flex flex-wrap items-center gap-2">
              {canEdit && !batchRunning ? (
                <button
                  type="button"
                  className="rounded-lg border border-border px-3 py-2 text-xs font-medium text-muted-foreground transition hover:border-foreground/25 hover:text-foreground"
                  onClick={clearFila}
                >
                  Limpar fila
                </button>
              ) : null}
              {canEdit ? (
                <button
                  type="button"
                  className={BTN_PRIMARIO}
                  disabled={!canInterpret}
                  onClick={() => void onInterpretFotos()}
                >
                  {batchRunning
                    ? "Análise em andamento…"
                    : `Analisar ${pendingCount || fila.length} foto(s)`}
                </button>
              ) : null}
            </div>
          </div>
          <ul className="space-y-2">
            {fila.map((item) => (
              <li
                key={item.clientId}
                className="flex items-center gap-3 rounded-lg border border-border bg-surface-elevated/50 px-3 py-2"
              >
                <div className="h-12 w-12 shrink-0 overflow-hidden rounded-md bg-muted">
                  {item.previewUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={item.previewUrl} alt="" className="h-full w-full object-cover" />
                  ) : (
                    <span className="flex h-full items-center justify-center text-[10px] text-muted-foreground">
                      ?
                    </span>
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm text-foreground">{item.nome}</p>
                  <p
                    className={`text-xs ${
                      item.status === "error" ? "text-red-600 dark:text-red-400" : "text-muted-foreground"
                    }`}
                  >
                    {statusLabel(item.status, item.error)}
                  </p>
                </div>
                {canEdit && !batchRunning ? (
                  <button
                    type="button"
                    className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-muted-foreground transition hover:bg-muted hover:text-foreground"
                    onClick={() => removeFromFila(item.clientId)}
                    aria-label={`Remover ${item.nome} da fila`}
                    title="Remover"
                  >
                    <span aria-hidden className="text-lg leading-none">
                      ×
                    </span>
                  </button>
                ) : null}
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {temResultado && !batchRunning ? (
        <IdentidadeMarcaResultado
          dados={dados}
          canEdit={canEdit}
          onFieldChange={onFieldChange}
          visible
        />
      ) : null}
    </div>
  );
}

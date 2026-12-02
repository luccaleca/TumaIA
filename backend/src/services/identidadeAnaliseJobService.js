import { z } from "zod";
import {
  identidadeCompletude,
  mergeIdentidadePaletteFields,
  normalizeIdentidadeDados,
} from "../modules/empresas/identidadeMarca.js";
import { analisarIdentidadeMarca, analisarIdentidadeMarcaLote } from "./identidadeMarcaService.js";
import {
  deleteIdentidadeTempIds,
  readIdentidadeTempImage,
  saveIdentidadeTempImage,
} from "./identidadeTempStore.js";
import { fetchImageBuffer } from "./llamaVisionImage.js";
import { resolveFetchableImageUrlForMidia } from "./referenceMidiaUrls.js";

const JOB_SELECT = [
  "id_identidade_analise_job",
  "id_empresa",
  "criado_por_usuario_id",
  "status",
  "payload_json",
  "progresso_json",
  "dados_base_json",
  "dados_resultado_json",
  "erro",
  "data_criacao",
  "data_atualizacao",
  "data_inicio",
  "data_fim",
].join(", ");

const jobImageItem = z.object({
  image_base64: z.string().min(8).max(12_000_000),
  mime_type: z.string().max(100).optional(),
  nome_arquivo: z.string().max(200).optional(),
  legenda: z.string().max(8000).optional(),
});

const jobCreateBody = z
  .object({
    midia_ids: z.array(z.string().uuid()).max(12).optional(),
    temp_ids: z.array(z.string().uuid()).max(12).optional(),
    images: z.array(jobImageItem).max(12).optional(),
    inclui_site: z.boolean().optional().default(false),
    dados_base: z.record(z.string(), z.unknown()).optional().default({}),
    site_url: z.string().max(500).optional(),
    legenda_post: z.string().max(8000).optional(),
    modo_lote: z.boolean().optional().default(false),
  })
  .superRefine((data, ctx) => {
    const midiaN = Array.isArray(data.midia_ids) ? data.midia_ids.length : 0;
    const tempN = Array.isArray(data.temp_ids) ? data.temp_ids.length : 0;
    const imgN = Array.isArray(data.images) ? data.images.length : 0;
    const fontes = [midiaN > 0, tempN > 0, imgN > 0].filter(Boolean).length;
    if (fontes !== 1) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Envie midia_ids OU temp_ids OU images (apenas uma fonte).",
      });
      return;
    }
    if (midiaN > 0 && midiaN < 1) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: "midia_ids vazio." });
    }
  });

const TEXT_KEYS = [
  "sobre_empresa",
  "segmento",
  "tom_voz",
  "estilo_visual",
  "assinatura_visual",
  "variacoes_campanha",
  "regras_repeticao",
  "estrategia_cor_campanha",
  "evitar",
  "publico",
  "exemplo_frase_marca",
  "site_url",
  "legenda_referencia",
];

const runningJobs = new Set();
const cancelledJobs = new Set();

/** Sem atualização: job travado (LLM/rede/processo morto). */
const STALE_MS = 8 * 60 * 1000;
/** Após restart: status running/queued no DB mas processo não está na memória. */
const ORPHAN_GRACE_MS = 45 * 1000;

function jobUpdatedAtMs(row) {
  const raw = row?.data_atualizacao || row?.data_inicio || row?.data_criacao || null;
  const ms = raw ? Date.parse(String(raw)) : NaN;
  return Number.isFinite(ms) ? ms : 0;
}

export function isIdentidadeAnaliseJobStale(row, nowMs = Date.now()) {
  if (!row || typeof row !== "object") return false;
  const status = String(row.status ?? "").trim();
  if (status !== "queued" && status !== "running") return false;
  const updated = jobUpdatedAtMs(row);
  if (!updated) return true;
  return nowMs - updated >= STALE_MS;
}

function isIdentidadeAnaliseJobOrphan(row, nowMs = Date.now()) {
  if (!row || typeof row !== "object") return false;
  const status = String(row.status ?? "").trim();
  if (status !== "queued" && status !== "running") return false;
  const idJob = String(row.id_identidade_analise_job ?? "").trim();
  if (!idJob || runningJobs.has(idJob)) return false;
  const updated = jobUpdatedAtMs(row);
  if (!updated) return true;
  return nowMs - updated >= ORPHAN_GRACE_MS;
}

function wasIdentidadeAnaliseJobCancelled(idJob) {
  const id = String(idJob || "").trim();
  if (!id || !cancelledJobs.has(id)) return false;
  cancelledJobs.delete(id);
  return true;
}

function tempIdsFromPayload(payload) {
  const src = payload && typeof payload === "object" ? payload : {};
  return [...new Set((Array.isArray(src.temp_ids) ? src.temp_ids : []).map((id) => String(id || "").trim()).filter(Boolean))];
}

async function cleanupJobTemps(idEmpresa, payload) {
  const ids = tempIdsFromPayload(payload);
  if (!ids.length) return;
  await deleteIdentidadeTempIds(idEmpresa, ids).catch(() => {});
}

async function failIdentidadeAnaliseJob(supabase, row, erro) {
  const idJob = String(row?.id_identidade_analise_job ?? "").trim();
  if (!idJob) return null;
  cancelledJobs.add(idJob);
  runningJobs.delete(idJob);
  const data = await updateJobRow(supabase, idJob, {
    status: "failed",
    erro: String(erro || "Análise interrompida. Inicie novamente.").trim(),
    data_fim: new Date().toISOString(),
  });
  await cleanupJobTemps(row.id_empresa, row.payload_json);
  return data;
}

function cloneItems(items) {
  return Array.isArray(items)
    ? items.map((item) => ({
        id_midia: String(item?.id_midia ?? "").trim() || null,
        id_temp: String(item?.id_temp ?? "").trim() || null,
        nome: String(item?.nome ?? "").trim(),
        preview_url: String(item?.preview_url ?? "").trim() || null,
        status: String(item?.status ?? "pending").trim() || "pending",
        error: String(item?.error ?? "").trim() || null,
      }))
    : [];
}

function normalizeProgress(raw) {
  const src = raw && typeof raw === "object" ? raw : {};
  const items = cloneItems(src.items);
  const pctRaw = Number(src.pct);
  return {
    fotoTotal: Math.max(0, Number(src.fotoTotal) || items.length || 0),
    fotoConcluidas: Math.max(0, Number(src.fotoConcluidas) || 0),
    fotoAtual: Math.max(0, Number(src.fotoAtual) || 0),
    fase: src.fase === "site" ? "site" : src.fase === "foto" ? "foto" : "foto",
    incluiSite: src.incluiSite === true,
    etapa: String(src.etapa ?? "").trim() || null,
    pct: Number.isFinite(pctRaw) ? Math.min(99, Math.max(0, Math.round(pctRaw))) : null,
    items,
  };
}

/**
 * % estimado a partir da fase do lote (evita barra presa em ~19%).
 * @param {string} fase
 * @param {Record<string, unknown> | undefined} detalhe
 * @param {{ fotoTotal?: number, fotoConcluidas?: number }} progress
 */
function pctFromAnaliseFase(fase, detalhe, progress) {
  const f = String(fase || "").trim();
  const total = Math.max(1, Number(progress?.fotoTotal) || 1);
  const lotes = Math.max(1, Number(detalhe?.lotes) || 1);
  const lote = Math.min(lotes, Math.max(1, Number(detalhe?.lote) || 1));
  if (f === "extraindo_cores") return 12;
  if (f === "preparando_imagens") return 20;
  if (f === "lendo_imagens") {
    // Durante o call de visão do lote N: 25% → 82%
    const base = 25;
    const span = 57;
    const doneFrac = (lote - 1) / lotes;
    const inLote = 0.45;
    return Math.round(base + span * (doneFrac + inLote / lotes));
  }
  if (f === "lote_ok") {
    return Math.round(25 + 57 * (lote / lotes));
  }
  if (f === "identificando_layouts" || f === "entendendo_estilo") return 90;
  if (f === "pronto") return 96;
  const concluidas = Math.max(0, Number(progress?.fotoConcluidas) || 0);
  return Math.min(85, Math.round(8 + (concluidas / total) * 75));
}

export function serializeIdentidadeAnaliseJobRow(row) {
  if (!row || typeof row !== "object") return null;
  const progress = normalizeProgress(row.progresso_json);
  const dadosResultado =
    row.dados_resultado_json && typeof row.dados_resultado_json === "object"
      ? normalizeIdentidadeDados(row.dados_resultado_json)
      : null;
  return {
    id_job: String(row.id_identidade_analise_job ?? "").trim() || null,
    status: String(row.status ?? "").trim() || "queued",
    progress,
    dados_base:
      row.dados_base_json && typeof row.dados_base_json === "object"
        ? normalizeIdentidadeDados(row.dados_base_json)
        : normalizeIdentidadeDados({}),
    dados_resultado: dadosResultado,
    completude: dadosResultado ? identidadeCompletude(dadosResultado) : null,
    error: String(row.erro ?? "").trim() || null,
    data_criacao: row.data_criacao ?? null,
    data_atualizacao: row.data_atualizacao ?? null,
    data_inicio: row.data_inicio ?? null,
    data_fim: row.data_fim ?? null,
  };
}

export function mergeIdentidadeSugestaoJob(current, sugestao) {
  const out = normalizeIdentidadeDados(current || {});
  const inc = normalizeIdentidadeDados(sugestao || {});

  for (const key of TEXT_KEYS) {
    const next = String(inc[key] ?? "").trim();
    const cur = String(out[key] ?? "").trim();
    if (!cur && next) out[key] = next;
  }

  const palette = mergeIdentidadePaletteFields(out, inc);
  out.cor_primaria = palette.cor_primaria;
  out.cor_secundaria = palette.cor_secundaria;
  out.cores_adicionais = palette.cores_adicionais;

  if (!out.id_midia_referencia_analise && inc.id_midia_referencia_analise) {
    out.id_midia_referencia_analise = inc.id_midia_referencia_analise;
  }
  if (!out.id_midia_logo && inc.id_midia_logo) {
    out.id_midia_logo = inc.id_midia_logo;
  }
  if ((!Array.isArray(out.layouts) || !out.layouts.length) && Array.isArray(inc.layouts) && inc.layouts.length) {
    out.layouts = inc.layouts;
  }
  if (!out.kit_visual && inc.kit_visual) {
    out.kit_visual = inc.kit_visual;
  }
  if (!out.legenda_referencia && inc.legenda_referencia) {
    out.legenda_referencia = inc.legenda_referencia;
  }
  return normalizeIdentidadeDados(out);
}

async function updateJobRow(supabase, idJob, patch) {
  const payload = {
    ...patch,
    data_atualizacao: new Date().toISOString(),
  };
  const { data, error } = await supabase
    .from("identidade_analise_job")
    .update(payload)
    .eq("id_identidade_analise_job", idJob)
    .select(JOB_SELECT)
    .single();
  if (error) throw new Error(error.message);
  return data;
}

async function loadMidiasByIds(supabase, idEmpresa, ids) {
  const clean = [...new Set((ids || []).map((id) => String(id || "").trim()).filter(Boolean))];
  if (!clean.length) return [];
  const { data, error } = await supabase
    .from("midia")
    .select("id_midia, nome_exibicao, nome_arquivo, url_arquivo, id_empresa, ativo")
    .eq("id_empresa", idEmpresa)
    .eq("ativo", true)
    .in("id_midia", clean);
  if (error) throw new Error(error.message);
  const byId = new Map((Array.isArray(data) ? data : []).map((row) => [String(row.id_midia ?? "").trim(), row]));
  return clean.map((id) => byId.get(id)).filter(Boolean);
}

function buildInitialProgress(items, incluiSite) {
  return {
    fotoTotal: items.length,
    fotoConcluidas: 0,
    fotoAtual: 0,
    fase: "foto",
    incluiSite,
    items: items.map((row) => ({
      id_midia: row.id_midia ? String(row.id_midia).trim() : null,
      id_temp: row.id_temp ? String(row.id_temp).trim() : null,
      nome: String(row.nome ?? "Imagem").trim() || "Imagem",
      preview_url: String(row.preview_url ?? "").trim() || null,
      status: "pending",
      error: null,
    })),
  };
}

async function fetchEmpresaAnaliseBase(supabase, idEmpresa) {
  const { data, error } = await supabase
    .from("empresa")
    .select("nome_fantasia, descricao, segmento, site_empresa")
    .eq("id_empresa", idEmpresa)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return data && typeof data === "object" ? data : null;
}

/**
 * @param {string} idEmpresa
 * @param {Array<{ id_midia?: string | null, id_temp?: string | null }>} items
 * @param {import("@supabase/supabase-js").SupabaseClient} supabase
 * @param {'midia' | 'temp'} fonte
 */
async function loadAnaliseBuffers(supabase, idEmpresa, items, fonte) {
  /** @type {Array<{ buffer: Buffer, mime_type: string, nome_arquivo: string, legenda: string, id_midia: string | null }>} */
  const out = [];
  if (fonte === "midia") {
    for (const item of items) {
      const id = String(item.id_midia || "").trim();
      if (!id) throw new Error("Item sem id_midia.");
      const { data: midia, error } = await supabase
        .from("midia")
        .select("id_midia, nome_exibicao, nome_arquivo, descricao, tipo_midia, caminho_storage, url_arquivo")
        .eq("id_empresa", idEmpresa)
        .eq("id_midia", id)
        .eq("ativo", true)
        .maybeSingle();
      if (error) throw new Error(error.message);
      if (!midia) throw new Error("Mídia de referência não encontrada.");
      const imageUrl = await resolveFetchableImageUrlForMidia(supabase, midia);
      const { buffer, mime } = await fetchImageBuffer(imageUrl);
      out.push({
        buffer,
        mime_type: mime,
        nome_arquivo: String(midia.nome_exibicao || midia.nome_arquivo || "Imagem"),
        legenda: String(midia.descricao || "").trim(),
        id_midia: id,
      });
    }
    return out;
  }

  for (const item of items) {
    const idTemp = String(item.id_temp || "").trim();
    if (!idTemp) throw new Error("Item sem id_temp.");
    const temp = await readIdentidadeTempImage(idEmpresa, idTemp);
    if (!temp) throw new Error("Imagem temporária expirada ou ausente. Busque os posts de novo.");
    out.push({
      buffer: temp.buffer,
      mime_type: temp.mime_type,
      nome_arquivo: temp.nome_arquivo,
      legenda: temp.legenda,
      id_midia: null,
    });
  }
  return out;
}

async function processIdentidadeAnaliseJob(supabase, row) {
  const serialized = serializeIdentidadeAnaliseJobRow(row);
  const idJob = serialized?.id_job;
  if (!idJob || runningJobs.has(idJob)) return;
  if (cancelledJobs.has(idJob)) {
    cancelledJobs.delete(idJob);
    return;
  }
  runningJobs.add(idJob);

  try {
    if (cancelledJobs.has(idJob)) {
      cancelledJobs.delete(idJob);
      return;
    }
    let currentRow = await updateJobRow(supabase, idJob, {
      status: "running",
      data_inicio: row.data_inicio || new Date().toISOString(),
    });
    if (wasIdentidadeAnaliseJobCancelled(idJob)) {
      try {
        await updateJobRow(supabase, idJob, {
          status: "failed",
          erro: "Análise interrompida para reinício.",
          data_fim: new Date().toISOString(),
        });
      } catch {
        /* ignore */
      }
      await cleanupJobTemps(row.id_empresa, row.payload_json);
      return;
    }

    const payload = currentRow.payload_json && typeof currentRow.payload_json === "object" ? currentRow.payload_json : {};
    const progress = normalizeProgress(currentRow.progresso_json);
    const empresaRow = await fetchEmpresaAnaliseBase(supabase, currentRow.id_empresa);
    let merged = normalizeIdentidadeDados(currentRow.dados_base_json || {});
    let okCount = 0;
    let firstError = null;
    const legendaPost = typeof payload.legenda_post === "string" ? payload.legenda_post.trim() : "";
    const fonte = payload.fonte === "midia" ? "midia" : "temp";
    const useLote =
      payload.modo_lote === true ||
      (progress.items.length > 1 && Boolean(legendaPost)) ||
      progress.items.length >= 2;

    if (useLote && progress.items.length) {
      progress.fase = "foto";
      progress.fotoAtual = 1;
      progress.etapa = "lendo_imagens";
      for (let i = 0; i < progress.items.length; i++) {
        progress.items[i] = { ...progress.items[i], status: "analyzing", error: null };
      }
      currentRow = await updateJobRow(supabase, idJob, { progresso_json: progress });
      try {
        const buffers = await loadAnaliseBuffers(supabase, currentRow.id_empresa, progress.items, fonte);
        const onLoteProgress = async (fase, detalhe) => {
          const d = detalhe && typeof detalhe === "object" ? detalhe : {};
          progress.etapa = String(fase || "");
          const lotes = Math.max(1, Number(d.lotes) || 1);
          const lote = Math.min(lotes, Math.max(1, Number(d.lote) || 1));
          if (d.lotes) {
            progress.fotoConcluidas = Math.min(
              progress.fotoTotal,
              Math.round(((lote - (fase === "lote_ok" ? 0 : 1)) / lotes) * progress.fotoTotal),
            );
            progress.fotoAtual = Math.min(
              progress.fotoTotal,
              Math.max(1, Math.round((lote / lotes) * progress.fotoTotal)),
            );
          }
          const pctHint = Number(d.pct);
          progress.pct = Number.isFinite(pctHint)
            ? Math.min(99, Math.max(0, Math.round(pctHint)))
            : pctFromAnaliseFase(fase, d, progress);
          await updateJobRow(supabase, idJob, { progresso_json: progress });
        };
        const loteOpts =
          fonte === "midia"
            ? {
                midia_ids: progress.items.map((item) => item.id_midia).filter(Boolean),
                legenda_post: legendaPost,
                onProgress: onLoteProgress,
              }
            : {
                images: buffers,
                legenda_post: legendaPost,
                onProgress: onLoteProgress,
              };
        const out = await analisarIdentidadeMarcaLote(
          supabase,
          currentRow.id_empresa,
          loteOpts,
          empresaRow,
        );
        if (wasIdentidadeAnaliseJobCancelled(idJob)) {
          await cleanupJobTemps(currentRow.id_empresa, payload);
          return;
        }
        merged = mergeIdentidadeSugestaoJob(merged, out?.sugestao || {});
        okCount = progress.items.length;
        progress.fotoConcluidas = okCount;
        progress.fotoAtual = progress.fotoTotal;
        progress.etapa = "pronto";
        progress.pct = 96;
        for (let i = 0; i < progress.items.length; i++) {
          progress.items[i] = { ...progress.items[i], status: "done", error: null };
        }
        currentRow = await updateJobRow(supabase, idJob, {
          progresso_json: progress,
          dados_resultado_json: merged,
        });
      } catch (err) {
        if (wasIdentidadeAnaliseJobCancelled(idJob)) {
          await cleanupJobTemps(currentRow.id_empresa, payload);
          return;
        }
        const msg = err instanceof Error ? err.message : "Erro ao analisar posts.";
        firstError = msg;
        for (let i = 0; i < progress.items.length; i++) {
          progress.items[i] = { ...progress.items[i], status: "error", error: msg };
        }
        currentRow = await updateJobRow(supabase, idJob, { progresso_json: progress });
      }
    } else {
      for (let i = 0; i < progress.items.length; i++) {
        if (wasIdentidadeAnaliseJobCancelled(idJob)) {
          await cleanupJobTemps(currentRow.id_empresa, payload);
          return;
        }
        const item = progress.items[i];
        progress.fase = "foto";
        progress.fotoAtual = i + 1;
        progress.items[i] = { ...item, status: "analyzing", error: null };
        currentRow = await updateJobRow(supabase, idJob, { progresso_json: progress });

        try {
          let analyseOpts;
          if (fonte === "midia" && item.id_midia) {
            analyseOpts = {
              id_midia: item.id_midia,
              ...(legendaPost ? { legenda_post: legendaPost } : {}),
            };
          } else {
            const temp = await readIdentidadeTempImage(currentRow.id_empresa, item.id_temp);
            if (!temp) throw new Error("Imagem temporária expirada ou ausente.");
            analyseOpts = {
              image_base64: temp.buffer.toString("base64"),
              mime_type: temp.mime_type,
              nome_arquivo: temp.nome_arquivo,
              ...(legendaPost || temp.legenda
                ? { legenda_post: legendaPost || temp.legenda }
                : {}),
            };
          }
          const out = await analisarIdentidadeMarca(
            supabase,
            currentRow.id_empresa,
            analyseOpts,
            empresaRow,
          );
          if (wasIdentidadeAnaliseJobCancelled(idJob)) {
            await cleanupJobTemps(currentRow.id_empresa, payload);
            return;
          }
          merged = mergeIdentidadeSugestaoJob(merged, out?.sugestao || {});
          okCount += 1;
          progress.items[i] = { ...progress.items[i], status: "done", error: null };
          progress.fotoConcluidas = okCount;
          currentRow = await updateJobRow(supabase, idJob, {
            progresso_json: progress,
            dados_resultado_json: merged,
          });
        } catch (err) {
          if (wasIdentidadeAnaliseJobCancelled(idJob)) {
            await cleanupJobTemps(currentRow.id_empresa, payload);
            return;
          }
          const msg = err instanceof Error ? err.message : "Erro ao analisar foto.";
          if (!firstError) firstError = msg;
          progress.items[i] = { ...progress.items[i], status: "error", error: msg };
          currentRow = await updateJobRow(supabase, idJob, {
            progresso_json: progress,
          });
        }
      }
    }

    if (wasIdentidadeAnaliseJobCancelled(idJob)) {
      await cleanupJobTemps(currentRow.id_empresa, payload);
      return;
    }

    const incluiSite = payload.inclui_site === true;
    const siteUrl = typeof payload.site_url === "string" ? payload.site_url.trim() : "";
    if (incluiSite && okCount > 0) {
      progress.fase = "site";
      progress.fotoAtual = progress.fotoTotal;
      currentRow = await updateJobRow(supabase, idJob, { progresso_json: progress });
      try {
        const out = await analisarIdentidadeMarca(
          supabase,
          currentRow.id_empresa,
          siteUrl ? { site_url: siteUrl } : {},
          empresaRow,
        );
        if (wasIdentidadeAnaliseJobCancelled(idJob)) {
          await cleanupJobTemps(currentRow.id_empresa, payload);
          return;
        }
        merged = mergeIdentidadeSugestaoJob(merged, out?.sugestao || {});
        currentRow = await updateJobRow(supabase, idJob, {
          dados_resultado_json: merged,
          progresso_json: progress,
        });
      } catch (err) {
        if (wasIdentidadeAnaliseJobCancelled(idJob)) {
          await cleanupJobTemps(currentRow.id_empresa, payload);
          return;
        }
        const msg = err instanceof Error ? err.message : "Erro ao analisar site.";
        if (!firstError) firstError = msg;
      }
    }

    if (wasIdentidadeAnaliseJobCancelled(idJob)) {
      await cleanupJobTemps(currentRow.id_empresa, payload);
      return;
    }

    await updateJobRow(supabase, idJob, {
      status: okCount > 0 ? "completed" : "failed",
      erro: okCount > 0 ? null : firstError || "Nenhuma foto foi analisada com sucesso.",
      progresso_json: progress,
      dados_resultado_json: okCount > 0 ? merged : currentRow.dados_resultado_json,
      data_fim: new Date().toISOString(),
    });
    await cleanupJobTemps(currentRow.id_empresa, payload);
  } catch (err) {
    if (wasIdentidadeAnaliseJobCancelled(idJob)) {
      await cleanupJobTemps(row.id_empresa, row.payload_json);
      return;
    }
    const msg = err instanceof Error ? err.message : "Falha ao processar job de identidade.";
    try {
      await updateJobRow(supabase, row.id_identidade_analise_job, {
        status: "failed",
        erro: msg,
        data_fim: new Date().toISOString(),
      });
    } catch (updateErr) {
      console.error("identidadeAnaliseJob.updateFailure:", updateErr);
    }
    await cleanupJobTemps(row.id_empresa, row.payload_json);
  } finally {
    runningJobs.delete(String(row.id_identidade_analise_job ?? "").trim());
  }
}

/**
 * Job ativo morto → failed. Job órfão recente → retoma o processamento.
 * @returns {Promise<object | null>} row reconciliada (ou null)
 */
export async function reconcileIdentidadeAnaliseJobRow(supabase, row) {
  if (!row || typeof row !== "object") return null;
  const status = String(row.status ?? "").trim();
  if (status !== "queued" && status !== "running") return row;

  if (isIdentidadeAnaliseJobStale(row) || isIdentidadeAnaliseJobOrphan(row)) {
    return (
      (await failIdentidadeAnaliseJob(
        supabase,
        row,
        "A análise não concluiu a tempo. Envie as fotos de novo e toque em Analisar.",
      )) || row
    );
  }

  const idJob = String(row.id_identidade_analise_job ?? "").trim();
  if (idJob && !runningJobs.has(idJob)) {
    setTimeout(() => {
      void processIdentidadeAnaliseJob(supabase, row);
    }, 0);
  }
  return row;
}

export async function findLatestIdentidadeAnaliseJob(supabase, idEmpresa) {
  const { data, error } = await supabase
    .from("identidade_analise_job")
    .select(JOB_SELECT)
    .eq("id_empresa", idEmpresa)
    .order("data_criacao", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw new Error(error.message);
  const reconciled = await reconcileIdentidadeAnaliseJobRow(supabase, data);
  return serializeIdentidadeAnaliseJobRow(reconciled);
}

export async function findActiveIdentidadeAnaliseJob(supabase, idEmpresa) {
  const { data, error } = await supabase
    .from("identidade_analise_job")
    .select(JOB_SELECT)
    .eq("id_empresa", idEmpresa)
    .in("status", ["queued", "running"])
    .order("data_criacao", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) return null;
  const reconciled = await reconcileIdentidadeAnaliseJobRow(supabase, data);
  const status = String(reconciled?.status ?? "").trim();
  if (status !== "queued" && status !== "running") return null;
  return reconciled;
}

/**
 * Cancela job ativo (queued/running) da empresa — progresso some e o usuário pode reiniciar.
 */
export async function cancelIdentidadeAnaliseJob(supabase, idEmpresa) {
  const { data, error } = await supabase
    .from("identidade_analise_job")
    .select(JOB_SELECT)
    .eq("id_empresa", idEmpresa)
    .in("status", ["queued", "running"])
    .order("data_criacao", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) {
    return { ok: true, cancelled: false, job: null };
  }
  const failed = await failIdentidadeAnaliseJob(
    supabase,
    data,
    "Análise cancelada. Envie as fotos de novo e toque em Analisar.",
  );
  return {
    ok: true,
    cancelled: true,
    job: serializeIdentidadeAnaliseJobRow(failed || data),
  };
}

export async function createIdentidadeAnaliseJob(supabase, idEmpresa, idUsuario, rawBody) {
  const parsed = jobCreateBody.safeParse(rawBody ?? {});
  if (!parsed.success) {
    return { ok: false, status: 400, error: parsed.error.flatten() };
  }

  const existing = await findActiveIdentidadeAnaliseJob(supabase, idEmpresa);
  if (existing) {
    await failIdentidadeAnaliseJob(
      supabase,
      existing,
      "Análise anterior interrompida para reinício.",
    );
  }

  const body = parsed.data;
  const midiaIds = Array.isArray(body.midia_ids) ? body.midia_ids : [];
  let tempIds = Array.isArray(body.temp_ids) ? body.temp_ids : [];
  const images = Array.isArray(body.images) ? body.images : [];

  /** @type {Array<{ id_midia?: string | null, id_temp?: string | null, nome: string, preview_url: string | null }>} */
  let progressItems = [];
  /** @type {'midia' | 'temp'} */
  let fonte = "midia";

  if (midiaIds.length) {
    fonte = "midia";
    const rows = await loadMidiasByIds(supabase, idEmpresa, midiaIds);
    if (!rows.length) {
      return { ok: false, status: 400, error: "Nenhuma mídia válida foi enviada para análise." };
    }
    if (rows.length !== midiaIds.length) {
      return {
        ok: false,
        status: 400,
        error: "Uma ou mais fotos de análise não existem ou não pertencem a esta empresa.",
      };
    }
    progressItems = rows.map((row) => ({
      id_midia: String(row.id_midia ?? "").trim(),
      id_temp: null,
      nome: String(row.nome_exibicao ?? row.nome_arquivo ?? "Imagem").trim() || "Imagem",
      preview_url: String(row.url_arquivo ?? "").trim() || null,
    }));
  } else if (images.length) {
    fonte = "temp";
    tempIds = [];
    for (const img of images) {
      let buffer;
      try {
        buffer = Buffer.from(String(img.image_base64 || ""), "base64");
      } catch {
        return { ok: false, status: 400, error: "image_base64 inválido." };
      }
      if (!buffer.length) {
        return { ok: false, status: 400, error: "Imagem vazia." };
      }
      const saved = await saveIdentidadeTempImage(idEmpresa, {
        buffer,
        mime_type: img.mime_type,
        nome_arquivo: img.nome_arquivo,
        legenda: img.legenda,
      });
      tempIds.push(saved.id_temp);
      progressItems.push({
        id_midia: null,
        id_temp: saved.id_temp,
        nome: saved.nome_arquivo || "Imagem",
        preview_url: saved.thumb_url,
      });
    }
  } else {
    fonte = "temp";
    for (const idTemp of tempIds) {
      const temp = await readIdentidadeTempImage(idEmpresa, idTemp);
      if (!temp) {
        return {
          ok: false,
          status: 400,
          error: "Uma ou mais imagens temporárias expiraram. Busque o perfil de novo.",
        };
      }
      let thumb_url = null;
      if (temp.buffer.length < 180_000) {
        thumb_url = `data:${temp.mime_type};base64,${temp.buffer.toString("base64")}`;
      }
      progressItems.push({
        id_midia: null,
        id_temp: temp.id_temp,
        nome: temp.nome_arquivo || "Imagem",
        preview_url: thumb_url,
      });
    }
  }

  if (!progressItems.length) {
    return { ok: false, status: 400, error: "Nenhuma imagem válida foi enviada para análise." };
  }

  const modoLote =
    body.modo_lote === true || progressItems.length >= 2;

  const dadosBase = normalizeIdentidadeDados(body.dados_base || {});
  const progresso = buildInitialProgress(progressItems, body.inclui_site === true);
  const payloadJson = {
    fonte,
    midia_ids: fonte === "midia" ? progressItems.map((r) => r.id_midia).filter(Boolean) : [],
    temp_ids: fonte === "temp" ? tempIds : [],
    inclui_site: body.inclui_site === true,
    site_url: body.site_url ? String(body.site_url).trim() : "",
    legenda_post: body.legenda_post ? String(body.legenda_post).trim() : "",
    modo_lote: modoLote,
  };

  const { data, error } = await supabase
    .from("identidade_analise_job")
    .insert({
      id_empresa: idEmpresa,
      criado_por_usuario_id: idUsuario,
      status: "queued",
      payload_json: payloadJson,
      progresso_json: progresso,
      dados_base_json: dadosBase,
      dados_resultado_json: null,
      erro: null,
    })
    .select(JOB_SELECT)
    .single();
  if (error) {
    if (fonte === "temp" && images.length) {
      await deleteIdentidadeTempIds(idEmpresa, tempIds).catch(() => {});
    }
    return { ok: false, status: 500, error: error.message };
  }

  setTimeout(() => {
    void processIdentidadeAnaliseJob(supabase, data);
  }, 0);

  return { ok: true, status: 201, job: serializeIdentidadeAnaliseJobRow(data) };
}

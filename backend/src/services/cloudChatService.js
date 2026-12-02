/**
 * Chat cloud (sessão reutilizada) — motor conversacional externo ao Ollama.
 */

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Agent } from "tuma-cloud-chat-sdk";
import { env } from "../config.js";
import { buildConversaNaturalPromptHint } from "./chatConversaNatural.js";
import { parseJsonFromLlmContent } from "./llamaJsonParse.js";

const SESSION_TTL_MS_DEFAULT = 25 * 60 * 1000;
const MAX_WARM_SESSIONS = 8;

/** @type {Map<string, { agent: import("tuma-cloud-chat-sdk").SDKAgent, warm: boolean, lastUsed: number }>} */
const warmSessions = new Map();

function resolveApiKey() {
  const apiKey = String(env.CHAT_CLOUD_API_KEY || "").trim();
  if (!apiKey) {
    throw new Error("Não conseguimos responder. Tente de novo em instantes.");
  }
  return apiKey;
}

function resolveModelId() {
  return String(env.CHAT_CLOUD_MODEL || "grok-4.6").trim();
}

/**
 * Normaliza ids legados (`composer-2.5-fast`) para o formato aceito pelo SDK.
 * @returns {{ id: string, params?: Array<{ id: string, value: string }> }}
 */
export function resolveCloudChatModel() {
  const raw = resolveModelId();
  const lower = raw.toLowerCase();
  if (lower === "composer-2.5-fast" || lower === "composer-2-5-fast") {
    return { id: "composer-2.5", params: [{ id: "fast", value: "true" }] };
  }
  if (lower.endsWith("-fast") && !lower.includes(".")) {
    // ex.: legado inválido — tenta base sem sufixo
    const base = raw.slice(0, -5);
    if (base) return { id: base, params: [{ id: "fast", value: "true" }] };
  }
  return { id: raw };
}

function resolveLocalAgentCwd() {
  const configured = String(env.CHAT_CLOUD_LOCAL_CWD || "").trim();
  if (configured) {
    fs.mkdirSync(configured, { recursive: true });
    return configured;
  }
  const dir = path.join(os.tmpdir(), "tumaia-chat-agent");
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function buildAgentOptions() {
  const model = resolveCloudChatModel();
  const runtime = String(env.CHAT_CLOUD_RUNTIME || "local").trim().toLowerCase();
  /** @type {Record<string, unknown>} */
  const opts = {
    apiKey: resolveApiKey(),
    model,
    cloud: { skipReviewerRequest: true },
  };
  if (runtime !== "cloud") {
    opts.local = { cwd: resolveLocalAgentCwd() };
  }
  return opts;
}

/**
 * @param {string} dataUrl
 * @returns {{ data: string, mimeType: string } | null}
 */
function parseDataUrlImage(dataUrl) {
  const raw = String(dataUrl || "").trim();
  const m = /^data:([^;]+);base64,(.+)$/i.exec(raw);
  if (!m) return null;
  const mimeType = String(m[1] || "image/png").trim().toLowerCase() || "image/png";
  const data = String(m[2] || "").trim();
  if (!data) return null;
  return { data, mimeType };
}

function resolveTimeoutMs() {
  return Number(env.CHAT_CLOUD_TIMEOUT_MS) || 300_000;
}

function sessionTtlMs() {
  const n = Number(env.CHAT_CLOUD_SESSION_TTL_MS);
  return Number.isFinite(n) && n >= 60_000 ? n : SESSION_TTL_MS_DEFAULT;
}

/**
 * @param {{ agent?: import("tuma-cloud-chat-sdk").SDKAgent }} entry
 */
async function disposeSessionEntry(entry) {
  if (!entry?.agent) return;
  try {
    if (typeof entry.agent[Symbol.asyncDispose] === "function") {
      await entry.agent[Symbol.asyncDispose]();
    } else if (typeof entry.agent.close === "function") {
      entry.agent.close();
    }
  } catch {
    /* ignore */
  }
}

function pruneWarmSessions() {
  const now = Date.now();
  const ttl = sessionTtlMs();
  for (const [key, entry] of warmSessions) {
    if (now - entry.lastUsed > ttl) {
      void disposeSessionEntry(entry);
      warmSessions.delete(key);
    }
  }
  while (warmSessions.size > MAX_WARM_SESSIONS) {
    const oldest = [...warmSessions.entries()].sort((a, b) => a[1].lastUsed - b[1].lastUsed)[0];
    if (!oldest) break;
    void disposeSessionEntry(oldest[1]);
    warmSessions.delete(oldest[0]);
  }
}

const RE_IDENTITY_GREETING = /^o[ií]!?\s+sou\s+o\s+tuma\s+ia\b/i;

/**
 * @param {string} content
 */
function compressHistoryLine(content, role) {
  const t = String(content || "").trim();
  if (!t) return "";
  if (role === "assistant" && RE_IDENTITY_GREETING.test(t) && /precisa\s+hoje\??$/i.test(t)) {
    return "[já cumprimentou o usuário]";
  }
  return t.length > 240 ? `${t.slice(0, 237)}…` : t;
}

/**
 * Só mensagens do usuário — evita repetir a saudação da Tuma.
 * @param {Array<{ role: string, content: string }>} history
 */
function formatHistoryForCloud(history) {
  const users = (Array.isArray(history) ? history : [])
    .filter((h) => h?.role === "user")
    .slice(-3)
    .map((h) => {
      const line = compressHistoryLine(h.content, "user");
      return line ? `Usuário: ${line}` : null;
    })
    .filter(Boolean);
  return users.join("\n");
}

/**
 * Prompt curto na 1ª mensagem da sessão (identidade + histórico mínimo).
 * @param {{
 *   question: string,
 *   history?: Array<{ role: string, content: string }>,
 *   nomeFantasia?: string | null,
 *   chat_mode?: string | null,
 *   trainingBlock?: string | null,
 *   agenteMarcaMarkdown?: string | null,
 * }} input
 */
export function buildCloudChatPrompt(input) {
  const question = String(input.question || "").trim();
  const nomeFantasia = String(input.nomeFantasia || "").trim() || null;
  const chatMode = String(input.chat_mode || "").trim() || null;
  const agente = String(input.agenteMarcaMarkdown || input.trainingBlock || "").trim();
  const emp = nomeFantasia ? ` da ${nomeFantasia}` : "";
  const hist = formatHistoryForCloud(input.history);

  const lines = [
    "Você é a Tuma IA — assistente de marketing e criação de posts para Instagram.",
    `Responda em português do Brasil, tom de colega, em 2 a 4 frases curtas.`,
    `Não invente produtos${emp}. Não mencione APIs, modelos internos ou ferramentas de infraestrutura.`,
    "Nunca mencione correções, bugs, versões anteriores, nomes de arquivos internos, extensões ou detalhes técnicos. Responda como um produto pronto, descrevendo só o que o usuário pode fazer.",
    "Responda DIRETO o que o usuário perguntou. Não repita saudação nem «O que você precisa hoje?».",
    "Interprete linguagem humana: produto, intenção, tema, oferta, estilo e formato sem exigir formulário.",
    "Pergunte só o que faltar de verdade. Se produto/formato/preço constam no contexto, não pergunte de novo.",
    "Nunca diga que a imagem foi gerada sem a prévia real do sistema.",
    "Se pedirem post ou arte e o briefing estiver claro, diga que vai montar o resumo no painel para confirmar.",
  ];

  if (agente) {
    lines.push(
      "OBRIGATÓRIO: obedeça o bloco «Agente da marca» abaixo com prioridade sobre hábitos genéricos de IA.",
      "Em artes/briefings, não use poster genérico (logo só no rodapé, visual padrão de IA).",
    );
  }

  if (chatMode === "conversa_aberta") {
    lines.push(buildConversaNaturalPromptHint(nomeFantasia));
  } else if (chatMode === "identidade") {
    lines.push("Explique o que a Tuma faz de forma simples e acolhedora.");
  }

  const parts = [lines.join("\n")];
  if (agente) parts.push(agente.length > 3500 ? `${agente.slice(0, 3499)}…` : agente);
  if (hist) parts.push(`Histórico recente:\n${hist}`);
  parts.push(`Usuário: ${question}`);
  return parts.join("\n\n");
}

/**
 * O wait() do SDK pode terminar `finished` sem `result`.
 * O texto do assistente fica em conversation() → steps assistantMessage.
 * @param {unknown} turns
 */
export function extractAssistantTextFromConversation(turns) {
  const list = Array.isArray(turns) ? turns : [];
  const texts = [];
  for (const item of list) {
    const steps = item?.turn?.steps || item?.steps || [];
    if (!Array.isArray(steps)) continue;
    for (const step of steps) {
      if (step?.type !== "assistantMessage") continue;
      const t = String(step?.message?.text || "").trim();
      if (t) texts.push(t);
    }
  }
  return texts.join("\n\n").trim();
}

/**
 * @param {import("tuma-cloud-chat-sdk").Run} run
 * @param {import("tuma-cloud-chat-sdk").RunResult} result
 */
async function fillRunResultText(run, result) {
  if (String(result?.result || "").trim()) return result;
  if (typeof run.supports === "function" && !run.supports("conversation")) return result;
  try {
    const text = extractAssistantTextFromConversation(await run.conversation());
    if (!text) return result;
    return { ...result, result: text };
  } catch {
    return result;
  }
}

/**
 * @param {import("tuma-cloud-chat-sdk").Run} run
 */
async function waitForRun(run) {
  const timeoutMs = resolveTimeoutMs();
  let timer;
  try {
    const result = await Promise.race([
      run.wait(),
      new Promise((_, reject) => {
        timer = setTimeout(
          () => reject(new Error("Tempo esgotado aguardando o agente de chat.")),
          timeoutMs,
        );
      }),
    ]);
    return fillRunResultText(run, result);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/**
 * @param {import("tuma-cloud-chat-sdk").RunResult} result
 * @param {string} modelId
 * @param {"session_reuse" | "session_new" | "one_shot"} mode
 */
function normalizeRunResult(result, modelId, mode) {
  if (result.status === "error" || result.status === "cancelled") {
    throw new Error(String(result.result || result.error?.message || `Agente de chat: ${result.status}`));
  }
  const text = String(result.result || "").trim();
  if (!text) {
    throw new Error("Agente de chat retornou resposta vazia");
  }
  return {
    ok: true,
    text,
    model: modelId,
    durationMs: result.durationMs,
    provider: "cloud",
    cloud_session_mode: mode,
  };
}

/**
 * @param {string | null | undefined} sessionKey
 * @param {import("tuma-cloud-chat-sdk").SDKAgent} agent
 */
function storeWarmSession(sessionKey, agent) {
  const key = String(sessionKey || "").trim();
  if (!key) return;
  warmSessions.set(key, { agent, warm: true, lastUsed: Date.now() });
}

/**
 * @param {{
 *   question: string,
 *   history?: Array<{ role: string, content: string }>,
 *   sessionKey?: string | null,
 *   nomeFantasia?: string | null,
 *   chat_mode?: string | null,
 *   trainingBlock?: string | null,
 *   agenteMarcaMarkdown?: string | null,
 * }} input
 */
export async function promptCloudChat(input) {
  const question = String(input.question || "").trim();
  if (!question) {
    throw new Error("Mensagem vazia");
  }

  pruneWarmSessions();

  const sessionKey = String(input.sessionKey || "").trim();
  const modelId = resolveCloudChatModel().id;
  const existing = sessionKey ? warmSessions.get(sessionKey) : null;

  if (existing && Date.now() - existing.lastUsed <= sessionTtlMs()) {
    try {
      const run = await existing.agent.send(question);
      const result = await waitForRun(run);
      existing.lastUsed = Date.now();
      return normalizeRunResult(result, modelId, "session_reuse");
    } catch (err) {
      warmSessions.delete(sessionKey);
      await disposeSessionEntry(existing);
      if (!err?.isRetryable) {
        throw err;
      }
    }
  } else if (existing) {
    warmSessions.delete(sessionKey);
    await disposeSessionEntry(existing);
  }

  const firstMessage = buildCloudChatPrompt({
    question,
    history: input.history,
    nomeFantasia: input.nomeFantasia,
    chat_mode: input.chat_mode,
    trainingBlock: input.trainingBlock,
    agenteMarcaMarkdown: input.agenteMarcaMarkdown,
  });

  const opts = buildAgentOptions();
  const agent = await Agent.create(opts);
  try {
    const run = await agent.send(firstMessage);
    const result = await waitForRun(run);

    if (sessionKey) {
      storeWarmSession(sessionKey, agent);
      return normalizeRunResult(result, modelId, "session_new");
    }

    await disposeSessionEntry({ agent });
    return normalizeRunResult(result, modelId, "one_shot");
  } catch (err) {
    await disposeSessionEntry({ agent });
    if (err && typeof err === "object" && "isRetryable" in err) {
      const e = new Error(err.message || "Falha ao chamar o agente de chat");
      e.isRetryable = err.isRetryable;
      throw e;
    }
    throw err;
  }
}

/**
 * One-shot JSON via o mesmo agente cloud do chat (sem XAI_API_KEY).
 * @param {string} promptUser
 * @param {{
 *   imageDataUrl?: string | null,
 *   imageDataUrls?: Array<string | null | undefined>,
 *   temperatureHint?: string,
 * }} [opts]
 * @returns {Promise<{ parsed: unknown, model: string, rawContent: string }>}
 */
export async function promptCloudJson(promptUser, opts = {}) {
  const prompt = String(promptUser || "").trim();
  if (!prompt) throw new Error("Prompt vazio");

  const multi = Array.isArray(opts.imageDataUrls)
    ? opts.imageDataUrls.map((u) => (u ? parseDataUrlImage(u) : null)).filter(Boolean)
    : [];
  const single = !multi.length && opts.imageDataUrl ? parseDataUrlImage(opts.imageDataUrl) : null;
  const images = multi.length ? multi : single ? [single] : [];
  const modelId = resolveCloudChatModel().id;
  const agentOpts = buildAgentOptions();
  const agent = await Agent.create(agentOpts);

  const text = [
    prompt,
    "",
    "Responda APENAS um JSON válido (sem markdown, sem texto fora do JSON).",
  ].join("\n");

  /** @type {string | { text: string, images?: Array<{ data: string, mimeType: string }> }} */
  const message = images.length
    ? {
        text,
        images: images.map((image) => ({ data: image.data, mimeType: image.mimeType })),
      }
    : text;

  try {
    const run = await agent.send(message);
    const result = await waitForRun(run);
    const content = String(result?.result || "").trim();
    if (!content) throw new Error("Resposta vazia do agente cloud.");
    const parseResult = parseJsonFromLlmContent(content);
    if (!parseResult.ok) {
      const e = new Error("O agente cloud retornou JSON inválido");
      e.rawContent = parseResult.raw;
      throw e;
    }
    return { parsed: parseResult.parsed, model: modelId, rawContent: content };
  } catch (err) {
    if (err && typeof err === "object" && "isRetryable" in err) {
      const e = new Error(err.message || "Falha ao chamar o agente cloud");
      e.isRetryable = err.isRetryable;
      throw e;
    }
    throw err;
  } finally {
    await disposeSessionEntry({ agent });
  }
}

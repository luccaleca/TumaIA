import { env } from "../config.js";
import { resolveGrokImageApiKey, looksLikeCrsrPrefixedApiKey } from "./grokImageService.js";
import { parseJsonFromLlmContent } from "./llamaJsonParse.js";

const XAI_CHAT = "https://api.x.ai/v1/chat/completions";
const DEFAULT_TIMEOUT_MS = 180_000;

/**
 * Modelo Grok para análise de identidade (vision + texto).
 */
export function resolveGrokIdentidadeModel() {
  return String(
    env.IDENTIDADE_VISION_MODEL ||
      env.GROK_VISION_MODEL ||
      env.IDENTIDADE_ANALISE_MODEL ||
      "grok-4.6",
  ).trim();
}

/**
 * @returns {string}
 */
export function resolveGrokChatApiKey() {
  return resolveGrokImageApiKey();
}

/**
 * @param {Array<{ role: string, content: string | Array<Record<string, unknown>> }>} messages
 * @param {{
 *   temperature?: number,
 *   model?: string,
 *   timeoutMs?: number,
 *   expectJson?: boolean,
 * }} [options]
 */
async function grokChatCompletionFromMessages(messages, options = {}) {
  const apiKey = resolveGrokChatApiKey();
  if (!apiKey) {
    throw new Error(
      "Não conseguimos analisar as imagens. Tente de novo em alguns segundos.",
    );
  }
  if (looksLikeCrsrPrefixedApiKey(apiKey)) {
    throw new Error(
      "Não conseguimos analisar as imagens. Tente de novo em alguns segundos.",
    );
  }

  const model = String(options.model || resolveGrokIdentidadeModel()).trim();
  const temperature = typeof options.temperature === "number" ? options.temperature : 0.1;
  const timeoutMs = Number(options.timeoutMs) || DEFAULT_TIMEOUT_MS;
  const expectJson = options.expectJson !== false;

  const controller = new AbortController();
  const tid = setTimeout(() => controller.abort(), timeoutMs);
  let response;
  let payload;
  try {
    response = await fetch(XAI_CHAT, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model,
        messages,
        temperature,
      }),
      signal: controller.signal,
    });
    payload = await response.json().catch(() => ({}));
  } catch (err) {
    if (err instanceof Error && err.name === "AbortError") {
      throw new Error("Tempo esgotado na análise com Grok. Tente de novo em instantes.");
    }
    throw err;
  } finally {
    clearTimeout(tid);
  }

  if (!response.ok) {
    const detail =
      payload?.error?.message ||
      (typeof payload?.error === "string" ? payload.error : null) ||
      `Falha HTTP ${response.status} na xAI`;
    const err = new Error(detail);
    err.status = response.status;
    throw err;
  }

  const content = payload?.choices?.[0]?.message?.content;
  if (content == null || String(content).trim() === "") {
    throw new Error("Resposta vazia do Grok.");
  }

  const usage = {
    inputTokens: Number(payload?.usage?.prompt_tokens || 0),
    outputTokens: Number(payload?.usage?.completion_tokens || 0),
    totalTokens: Number(payload?.usage?.total_tokens || 0),
  };
  const resolvedModel = payload?.model || model;

  if (!expectJson) {
    return { text: String(content).trim(), usage, model: resolvedModel, rawContent: content };
  }

  const parseResult = parseJsonFromLlmContent(content);
  if (!parseResult.ok) {
    const e = new Error("O Grok retornou JSON inválido");
    e.llmUsage = usage;
    e.llmModel = resolvedModel;
    e.rawContent = parseResult.raw;
    throw e;
  }

  return { parsed: parseResult.parsed, usage, model: resolvedModel, rawContent: content };
}

/**
 * Texto → JSON (sem imagem).
 * @param {string} promptUser
 * @param {{ temperature?: number, model?: string, timeoutMs?: number }} [options]
 */
export async function grokChatCompletionJson(promptUser, options = {}) {
  return grokChatCompletionFromMessages([{ role: "user", content: String(promptUser || "") }], {
    ...options,
    expectJson: true,
  });
}

/**
 * Visão + texto → JSON (data URL ou https).
 * @param {string} promptText
 * @param {string[]} imageDataUrls
 * @param {{ temperature?: number, model?: string, timeoutMs?: number, detail?: 'auto' | 'low' | 'high' }} [options]
 */
export async function grokChatCompletionVisionJson(promptText, imageDataUrls, options = {}) {
  const images = (Array.isArray(imageDataUrls) ? imageDataUrls : [])
    .map((u) => String(u || "").trim())
    .filter(Boolean);
  if (!images.length) {
    throw new Error("Nenhuma imagem para análise visual.");
  }

  const detail = options.detail === "low" || options.detail === "high" ? options.detail : "high";
  const content = [
    { type: "text", text: String(promptText || "") },
    ...images.map((url) => ({
      type: "image_url",
      image_url: { url, detail },
    })),
  ];

  return grokChatCompletionFromMessages([{ role: "user", content }], {
    ...options,
    expectJson: true,
  });
}

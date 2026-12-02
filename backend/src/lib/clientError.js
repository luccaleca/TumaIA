/**
 * Erros devolvidos ao cliente (painel / WhatsApp).
 * Log técnico no servidor; mensagem amigável no payload.
 */

const TECH_RE =
  /\b(npm|node|\.env|api[_-]?key|xai_api|chat_cloud|llama_base|ollama|llava|qwen|grok|xai\b|replicate|openai|gpt-image|supabase|localhost|127\.0\.0\.1|ngrok|webhook|econnrefused|enotfound|fetch failed|stack|traceback)\b|status\s*[:=]?\s*\d{3}|HTTP\s*\d{3}/i;

/** @typedef {'generic' | 'network' | 'image' | 'identidade' | 'instagram' | 'auth' | 'chat' | 'upload' | 'timeout' | 'config'} ClientErrorContext */

const DEFAULTS = {
  generic: "Algo deu errado. Tente novamente em instantes.",
  network: "Não conseguimos conectar. Verifique sua internet e tente de novo.",
  image: "Não conseguimos gerar a imagem. Tente novamente.",
  identidade: "Não conseguimos analisar as imagens. Tente de novo em alguns segundos.",
  instagram: "Não conseguimos acessar esse perfil. Confira o @ e tente novamente.",
  auth: "Sua sessão expirou. Entre novamente.",
  chat: "Não conseguimos responder. Tente de novo em instantes.",
  upload: "Não conseguimos enviar o arquivo. Tente novamente.",
  timeout: "Isso demorou mais do que o esperado. Tente novamente em alguns segundos.",
  config: "Este recurso está temporariamente indisponível. Tente mais tarde.",
};

/**
 * @param {unknown} err
 */
function rawText(err) {
  if (err == null) return "";
  if (typeof err === "string") return err.trim();
  if (err instanceof Error) return String(err.message || "").trim();
  if (typeof err === "object" && err && typeof /** @type {any} */ (err).error === "string") {
    return String(/** @type {any} */ (err).error).trim();
  }
  if (typeof err === "object" && err && typeof /** @type {any} */ (err).message === "string") {
    return String(/** @type {any} */ (err).message).trim();
  }
  return "";
}

/**
 * @param {string} text
 */
export function looksTechnicalClientText(text) {
  const s = String(text || "").trim();
  if (!s) return true;
  return TECH_RE.test(s);
}

/**
 * @param {unknown} err
 * @param {ClientErrorContext} [contexto]
 * @param {string} [code]
 * @returns {{ error: string, code: string }}
 */
export function toClientError(err, contexto = "generic", code = "ERRO") {
  const ctx = DEFAULTS[contexto] ? contexto : "generic";
  const fallback = DEFAULTS[ctx];
  const raw = rawText(err);
  let message = fallback;

  if (raw) {
    if (/sess[aã]o|unauthorized|401|expir|n[aã]o autentic/i.test(raw)) {
      message = DEFAULTS.auth;
    } else if (
      /timeout|tempo esgotado|timed?\s*out|abort|fetch failed|econnrefused|enotfound|network/i.test(
        raw,
      )
    ) {
      if (
        ctx === "image" ||
        ctx === "identidade" ||
        ctx === "instagram" ||
        ctx === "chat" ||
        ctx === "upload"
      ) {
        message = fallback;
      } else if (/timeout|tempo esgotado|timed?\s*out|abort/i.test(raw)) {
        message = DEFAULTS.timeout;
      } else {
        message = DEFAULTS.network;
      }
    } else if (looksTechnicalClientText(raw)) {
      message = fallback;
    } else if (raw.length <= 180) {
      message = raw;
    }
  }

  return {
    error: message,
    code: String(code || "ERRO")
      .trim()
      .toUpperCase()
      .slice(0, 40) || "ERRO",
  };
}

/**
 * Envia JSON de erro amigável e registra o técnico no servidor.
 * @param {import("express").Response} res
 * @param {number} status
 * @param {unknown} err
 * @param {{ contexto?: ClientErrorContext, code?: string, logLabel?: string }} [opts]
 */
export function sendClientError(res, status, err, opts = {}) {
  const label = opts.logLabel || "api.error";
  console.error(label + ":", err instanceof Error ? err.stack || err.message : err);
  const body = toClientError(err, opts.contexto || "generic", opts.code || `HTTP_${status}`);
  if (!res.headersSent) {
    res.status(status).json(body);
  }
}

/**
 * Texto seguro para WhatsApp / chat (sem jargão técnico).
 * @param {unknown} err
 * @param {ClientErrorContext} [contexto]
 */
export function toUserFacingText(err, contexto = "generic") {
  return toClientError(err, contexto).error;
}

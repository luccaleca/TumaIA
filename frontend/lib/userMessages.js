/**
 * Mensagens amigáveis para o usuário final.
 * Detalhes técnicos ficam só no console (DevTools / servidor).
 */

/** @typedef {'generic' | 'network' | 'image' | 'identidade' | 'instagram' | 'auth' | 'chat' | 'upload' | 'timeout'} UserMessageContext */

const TECH_RE =
  /\b(npm|node\.?js|\.env|env\.|api[_-]?key|xai_api|chat_cloud|llama_base|ollama|llava|qwen|grok|xai\b|replicate|openai|gpt-image|supabase|localhost|127\.0\.0\.1|ngrok|webhook|econnrefused|enotfound|fetch failed|stack|traceback|undefined|NaN\b|TODO|debug|mock)\b|status\s*[:=]?\s*\d{3}|HTTP\s*\d{3}|\b\d{3}\b\s*(erro|error)/i;

const CONTEXT_DEFAULTS = {
  generic: "Algo deu errado. Tente novamente em instantes.",
  network: "Não conseguimos conectar. Verifique sua internet e tente de novo.",
  image: "Não conseguimos gerar a imagem. Tente novamente.",
  identidade: "Não conseguimos analisar as imagens. Tente de novo em alguns segundos.",
  instagram: "Não conseguimos acessar esse perfil. Confira o @ e tente novamente.",
  auth: "Sua sessão expirou. Entre novamente.",
  chat: "Não conseguimos responder. Tente de novo em instantes.",
  upload: "Não conseguimos enviar o arquivo. Tente novamente.",
  timeout: "Isso demorou mais do que o esperado. Tente novamente em alguns segundos.",
};

/**
 * @param {unknown} err
 * @returns {string}
 */
function rawErrorText(err) {
  if (err == null) return "";
  if (typeof err === "string") return err.trim();
  if (err instanceof Error) return String(err.message || "").trim();
  if (typeof err === "object") {
    const o = /** @type {Record<string, unknown>} */ (err);
    if (typeof o.error === "string") return o.error.trim();
    if (typeof o.message === "string") return o.message.trim();
    if (typeof o.msg === "string") return o.msg.trim();
  }
  return "";
}

/**
 * @param {string} text
 */
export function looksTechnicalUserText(text) {
  const s = String(text || "").trim();
  if (!s) return true;
  if (TECH_RE.test(s)) return true;
  if (/[{[]/.test(s) && /[}\]]/.test(s) && s.length > 80) return true;
  if (/^\s*Error:/i.test(s)) return true;
  if (/at\s+\S+\s*\(/i.test(s) && /:\d+:\d+/.test(s)) return true;
  return false;
}

/**
 * @param {unknown} err
 * @param {UserMessageContext} [contexto]
 * @returns {string}
 */
export function toUserMessage(err, contexto = "generic") {
  const ctx = CONTEXT_DEFAULTS[contexto] ? contexto : "generic";
  const fallback = CONTEXT_DEFAULTS[ctx];
  const raw = rawErrorText(err);

  if (!raw) return fallback;

  const lower = raw.toLowerCase();

  if (
    /sess[aã]o|n[aã]o autentic|unauthorized|401|expir|entre novamente|fa[cç]a login/i.test(raw)
  ) {
    return CONTEXT_DEFAULTS.auth;
  }

  const isTransient =
    /fetch failed|failed to fetch|econnrefused|enotfound|network|internet|conectar|servidor|timeout|tempo esgotado|aborterror|timed?\s*out/i.test(
      lower,
    );

  // Contexto de produto vence transient genérico (timeout de imagem ≠ “rede”).
  if (isTransient && (ctx === "image" || ctx === "identidade" || ctx === "instagram" || ctx === "chat" || ctx === "upload")) {
    return fallback;
  }
  if (isTransient) {
    if (ctx === "timeout" || /timeout|tempo esgotado|timed?\s*out/i.test(lower)) {
      return CONTEXT_DEFAULTS.timeout;
    }
    return CONTEXT_DEFAULTS.network;
  }

  if (ctx === "instagram" || /instagram|perfil|@\w+/i.test(raw)) {
    if (!looksTechnicalUserText(raw) && /informe|cole|link|perfil|post ou reel|@/i.test(raw)) {
      return raw.length > 180 ? fallback : raw;
    }
    if (looksTechnicalUserText(raw)) return CONTEXT_DEFAULTS.instagram;
  }
  if (
    looksTechnicalUserText(raw) &&
    (ctx === "image" || /imagem|gerar arte|preview|replicate|grok|openai/i.test(lower))
  ) {
    return CONTEXT_DEFAULTS.image;
  }
  if (
    looksTechnicalUserText(raw) &&
    (ctx === "identidade" || /identidade|analis/i.test(lower))
  ) {
    return CONTEXT_DEFAULTS.identidade;
  }

  if (looksTechnicalUserText(raw)) return fallback;

  // Texto já amigável e curto: reutiliza.
  if (raw.length <= 180 && !/[`<>]/.test(raw)) return raw;
  return fallback;
}

/**
 * Flag de UI de desenvolvimento (atalhos mock, painéis técnicos).
 */
export function showDebugUi() {
  if (typeof process === "undefined") return false;
  if (process.env.NODE_ENV === "production") return false;
  return String(process.env.NEXT_PUBLIC_SHOW_DEBUG || "")
    .trim()
    .toLowerCase() === "true";
}

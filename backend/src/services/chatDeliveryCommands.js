/** Edição incremental da prévia gerada. */
const IMAGE_REVISION_INSTRUCTIONS_RE = /^quero\s+alterar\s+a\s+imagem\s*:\s*(.+)$/is;

/** Regerar legenda com instruções do usuário (aceita lengeda/legend). */
const LEGENDA_TYPO = "(?:legenda|lengeda|legena|legend)";
const CAPTION_REVISION_INSTRUCTIONS_RE = new RegExp(
  `^(?:quero\\s+)?(?:alterar|mudar)\\s+(?:a\\s+)?${LEGENDA_TYPO}\\s*:\\s*(.+)$`,
  "is",
);

const GENERATE_CAPTION_RE = new RegExp(`^gerar\\s+${LEGENDA_TYPO}\\s*[!.?]*$`, "i");
const GENERATE_IMAGE_RE = /^gerar\s+imagem\s*[!.?]*$/i;
/** Aceita "publicar no instagram", "publicar instagram", "publicar no insta" e typos comuns (instragram). */
const PUBLISH_INSTAGRAM_RE =
  /^publica(?:r)?(?:\s+no)?\s+inst(?:r?agram|agran|a)\s*[!.?]*$/i;
const ADJUST_CAPTION_PROMPT_RE = new RegExp(
  `^(?:quero\\s+)?(?:alterar|mudar)\\s+(?:a\\s+)?${LEGENDA_TYPO}\\s*[!.?]*$`,
  "i",
);
const REVISE_IMAGE_PROMPT_RE = /^alterar\s+imagem\s*[!.?]*$/i;
const RESET_SESSION_RE =
  /^(?:nova\s+conversa|resetar|reiniciar|reinicia|reinicar|reinciar|reniciar)\s*[!.?]*$/i;

/** Aceite do resumo («sim», «pode», «ok», «manda ver», «aceito»…) — vira «gerar imagem» quando o resumo está pronto. */
const BRIEFING_ACCEPT_RE =
  /^(sim|ok|okay|pode|gera|gerar|manda|bora|vai|isso|fechado|fechou|beleza|perfeito|show|aceito|aceita|confirmo|confirma|confirmado|confirmada|manda\s+ver|pode\s+(gerar|mandar|seguir|fazer|ir)|isso\s+mesmo|sim\s+pode|pode\s+sim|pode\s+gerar\s+a\s+imagem|gera\s+a\s+imagem)[!.,\s]*$/i;

/**
 * @param {string} text
 */
export function isBriefingAcceptPhrase(text) {
  return BRIEFING_ACCEPT_RE.test(String(text || "").trim());
}

/**
 * @param {string} text
 * @returns {{
 *   type:
 *     | "revise_image"
 *     | "revise_image_prompt"
 *     | "generate_image"
 *     | "generate_caption"
 *     | "regenerate_caption"
 *     | "adjust_caption_prompt"
 *     | "publish_instagram"
 *     | "reset_session";
 *   instructions?: string;
 * } | null}
 */
export function parseTypedDeliveryCommand(text) {
  const raw = String(text || "").trim();
  if (!raw) return null;

  const imageRevision = raw.match(IMAGE_REVISION_INSTRUCTIONS_RE);
  if (imageRevision) {
    const instructions = imageRevision[1].trim();
    return instructions.length >= 3 ? { type: "revise_image", instructions } : null;
  }

  const captionRevision = raw.match(CAPTION_REVISION_INSTRUCTIONS_RE);
  if (captionRevision) {
    const instructions = captionRevision[1].trim();
    return instructions.length >= 3 ? { type: "regenerate_caption", instructions } : null;
  }

  if (GENERATE_IMAGE_RE.test(raw)) return { type: "generate_image" };
  if (GENERATE_CAPTION_RE.test(raw)) return { type: "generate_caption" };
  if (PUBLISH_INSTAGRAM_RE.test(raw)) return { type: "publish_instagram" };
  if (ADJUST_CAPTION_PROMPT_RE.test(raw)) return { type: "adjust_caption_prompt" };
  if (REVISE_IMAGE_PROMPT_RE.test(raw)) return { type: "revise_image_prompt" };
  if (RESET_SESSION_RE.test(raw)) return { type: "reset_session" };

  return null;
}

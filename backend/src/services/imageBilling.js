import { env, getImageProvider } from "../config.js";
import { toClientError } from "../lib/clientError.js";
import {
  assertReplicateBillingAllowed,
  assertReplicateBurst,
  assertReplicateDailySuccessCap,
  recordReplicateImageOutcome,
} from "./replicateUsage.js";
import { resolveGrokImageApiKey, looksLikeCrsrPrefixedApiKey } from "./grokImageService.js";

export function imageDailySuccessCap() {
  const v = env.IMAGE_DAILY_SUCCESS_CAP ?? env.REPLICATE_DAILY_SUCCESS_CAP;
  return Number(v) || 0;
}

export function imageBurstPerMinute() {
  const v = env.IMAGE_BURST_PER_MINUTE ?? env.REPLICATE_BURST_PER_MINUTE;
  return Number(v) || 0;
}

export function assertImageBillingAllowed() {
  const provider = getImageProvider();

  if (provider === "grok") {
    if (!env.GROK_ALLOW_BILLING) {
      console.error("imageBilling: GROK_ALLOW_BILLING desligado");
      return { ok: false, status: 503, ...toClientError(null, "image", "IMAGE_OFF") };
    }
    if (!resolveGrokImageApiKey()) {
      const hasCrsrOnly = looksLikeCrsrPrefixedApiKey(env.CHAT_CLOUD_API_KEY || "");
      console.error(
        "imageBilling: chave de imagem ausente",
        hasCrsrOnly ? "(crsr_ não serve para imagem)" : "",
      );
      return { ok: false, status: 503, ...toClientError(null, "image", "IMAGE_CONFIG") };
    }
    return { ok: true };
  }

  if (provider === "replicate") {
    return assertReplicateBillingAllowed();
  }

  if (!env.OPENAI_ALLOW_BILLING) {
    console.error("imageBilling: OPENAI_ALLOW_BILLING desligado");
    return { ok: false, status: 503, ...toClientError(null, "image", "IMAGE_OFF") };
  }
  if (!(env.OPENAI_API_KEY || "").trim()) {
    console.error("imageBilling: OPENAI_API_KEY ausente");
    return { ok: false, status: 503, ...toClientError(null, "image", "IMAGE_CONFIG") };
  }
  return { ok: true };
}

export function assertImagePostBurst() {
  return assertReplicateBurst("post", imageBurstPerMinute());
}

export async function assertImageDailySuccessCap() {
  return assertReplicateDailySuccessCap(imageDailySuccessCap());
}

/**
 * @param {{ ok: boolean, model?: string, error?: string }} row
 */
export async function recordImageGenerationOutcome(row) {
  return recordReplicateImageOutcome(row);
}

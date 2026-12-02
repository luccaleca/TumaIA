/**
 * Camada 3: LLM no Node — cloud ou Ollama; sem worker Python / RAG.
 */

import { env, isCloudChatLlm } from "../config.js";
import { DEFAULT_OLLAMA_CHAT_MODEL } from "../ollamaDefaults.js";
import { buildConversaNaturalPromptHint } from "./chatConversaNatural.js";
import { llamaChatCompletionText } from "./llamaOpenAiClient.js";
import { promptCloudChat } from "./cloudChatService.js";

/**
 * @param {Array<{ role: string, content: string }>} history
 */
function formatHistoryForPrompt(history) {
  const tail = (Array.isArray(history) ? history : []).slice(-4);
  if (!tail.length) return "";
  return tail.map((h) => `${h.role === "assistant" ? "Tuma" : "Usuário"}: ${h.content}`).join("\n");
}

/**
 * @param {{
 *   question: string,
 *   history?: Array<{ role: string, content: string }>,
 *   trainingBlock?: string,
 *   chat_mode?: string | null,
 *   nomeFantasia?: string | null,
 * }} input
 */
export function buildNodeChatLlmPrompt(input) {
  const question = String(input.question || "").trim();
  const nomeFantasia = String(input.nomeFantasia || "").trim() || null;
  const chatMode = String(input.chat_mode || "").trim() || null;
  const trainingBlock = String(input.trainingBlock || "").trim();
  const hist = formatHistoryForPrompt(input.history);

  const emp = nomeFantasia ? ` da ${nomeFantasia}` : "";
  const lines = [
    "Você é o Tuma IA — assistente de marketing e criação de posts para Instagram.",
    "Português do Brasil, tom de colega, respostas curtas (2 a 5 frases).",
    `Não invente produtos${emp}; use só o contexto abaixo quando existir.`,
    "Não mencione RAG, embeddings, Chroma, Ollama, Supabase ou APIs internas.",
    "Nunca mencione correções, bugs, versões anteriores, nomes de arquivos internos, extensões ou detalhes técnicos. Responda como um produto pronto, descrevendo só o que o usuário pode fazer.",
    "Interprete linguagem humana sem exigir formulário; pergunte só o que faltar.",
    "Nunca afirme que a imagem foi gerada sem prévia real.",
    "Se pedirem post ou arte com briefing claro, diga que monta o resumo no painel para confirmar.",
    "PROIBIDO: «não entendi», «isso foge do escopo», listar produtos sem pedido.",
  ];

  if (chatMode === "conversa_aberta") {
    lines.push(buildConversaNaturalPromptHint(nomeFantasia));
  } else if (chatMode === "identidade") {
    lines.push(
      "[Modo identidade] Responda sobre o que o Tuma faz, capacidades e temas leves do perfil da marca.",
    );
  } else if (trainingBlock) {
    lines.push(
      "[Contexto da empresa] Use os dados abaixo com fidelidade; se não souber, diga com honestidade.",
    );
  }

  const parts = [lines.join("\n")];
  if (trainingBlock) parts.push(trainingBlock);
  if (hist) parts.push(`Histórico recente:\n${hist}`);
  parts.push(`Usuário: ${question}`);
  return parts.join("\n\n");
}

/**
 * @param {string | null} nomeFantasia
 */
export function nodeChatLlmUnavailableFallback(nomeFantasia = null) {
  const emp = nomeFantasia ? ` da ${nomeFantasia}` : "";
  if (isCloudChatLlm()) {
    return (
      `Não consegui falar com o assistente. ` +
      `Se quiser um post${emp}, descreva o produto e o que imagina na arte.`
    );
  }
  return (
    `Não consegui falar com o assistente. ` +
    `Se quiser um post${emp}, descreva o produto e o que imagina na arte — eu monto o resumo pra você confirmar.`
  );
}

function resolveFastChatModel() {
  return (
    String(env.OLLAMA_FAST_CHAT_MODEL || "").trim() ||
    String(env.LLAMA_MODEL || "").trim() ||
    DEFAULT_OLLAMA_CHAT_MODEL
  );
}

/**
 * @param {{
 *   question: string,
 *   history?: Array<{ role: string, content: string }>,
 *   trainingBlock?: string,
 *   chat_mode?: string | null,
 *   nomeFantasia?: string | null,
 *   sessionKey?: string | null,
 *   agenteMarcaMarkdown?: string | null,
 * }} input
 */
export async function runNodeChatLlm(input) {
  const chatMode = String(input.chat_mode || "").trim() || null;

  if (isCloudChatLlm()) {
    const t0 = Date.now();
    try {
      const out = await promptCloudChat({
        question: input.question,
        history: input.history,
        sessionKey: input.sessionKey,
        nomeFantasia: input.nomeFantasia,
        chat_mode: chatMode,
        trainingBlock: input.trainingBlock,
        agenteMarcaMarkdown: input.agenteMarcaMarkdown ?? input.trainingBlock,
      });
      const elapsedMs = Date.now() - t0;
      if (elapsedMs > 5_000) {
        const mode = out.cloud_session_mode === "session_reuse" ? "reuse" : "nova sessão";
        console.info(`[ia/chat] agente cloud (${mode}) em ${Math.round(elapsedMs / 1000)}s`);
      }
      return {
        ok: true,
        text: out.text,
        model: out.model,
        provider: "cloud",
        cloud_session_mode: out.cloud_session_mode,
      };
    } catch (err) {
      console.warn(
        "[ia/chat] agente cloud falhou:",
        err instanceof Error ? err.message : err,
      );
      return { ok: false, error: err, provider: "cloud" };
    }
  }

  const prompt = buildNodeChatLlmPrompt(input);
  const timeoutMs =
    chatMode === "conversa_aberta"
      ? Number(env.CHAT_NATURAL_REQUEST_TIMEOUT_MS) || 90_000
      : 120_000;

  try {
    const out = await llamaChatCompletionText(prompt, {
      model: resolveFastChatModel(),
      temperature: chatMode === "conversa_aberta" ? 0.5 : 0.38,
      timeoutMs,
      timeoutMessage:
        "Tempo esgotado aguardando o modelo de chat. Tente de novo em instantes.",
    });
    const text = String(out.text || "").trim();
    if (!text) {
      return { ok: false, error: new Error("Resposta vazia do modelo") };
    }
    return { ok: true, text, model: out.model };
  } catch (err) {
    return { ok: false, error: err };
  }
}

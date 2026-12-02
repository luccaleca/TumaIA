import assert from "node:assert/strict";
import { describe, it } from "node:test";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  looksTechnicalUserText,
  toUserMessage,
} from "../../frontend/lib/userMessages.js";
import { looksTechnicalClientText, toClientError } from "../../backend/src/lib/clientError.js";

const FORBIDDEN =
  /\b(npm|node\.?js|\.env|API_KEY|Ollama|localhost|127\.0\.0\.1|stack|ECONNREFUSED|fetch failed)\b|status\s*[:=]?\s*\d{3}|HTTP\s*\d{3}/i;

describe("toUserMessage", () => {
  it("nunca devolve texto técnico proibido", () => {
    const samples = [
      "Configure LLAMA_BASE_URL no .env",
      "defina CHAT_CLOUD_API_KEY no backend/.env",
      "Verifique se o backend está rodando (npm run dev).",
      "confira se o Ollama está ligado",
      "Replicate POST predictions: 422 {...}",
      "ECONNREFUSED 127.0.0.1:11434",
      "fetch failed",
      "Error: boom\n    at Object.<anonymous> (file.js:1:1)",
      { message: "XAI_API_KEY ausente" },
      new Error("OPENAI_API_KEY não configurada."),
    ];
    for (const s of samples) {
      const out = toUserMessage(s, "generic");
      assert.equal(FORBIDDEN.test(out), false, out);
      assert.equal(looksTechnicalUserText(out), false, out);
      assert.ok(out.length > 10);
    }
  });

  it("usa mensagens por contexto", () => {
    assert.match(toUserMessage("timeout", "image"), /imagem/i);
    assert.match(toUserMessage("timeout", "identidade"), /analis|imagens/i);
    assert.match(toUserMessage("sessão expirada", "auth"), /sessão|entre/i);
    assert.match(toUserMessage("fetch failed", "network"), /conectar|internet/i);
  });
});

describe("toClientError (backend)", () => {
  it("não devolve jargão técnico", () => {
    const out = toClientError("Configure LLAMA_BASE_URL no .env", "image", "X");
    assert.equal(looksTechnicalClientText(out.error), false);
    assert.equal(FORBIDDEN.test(out.error), false);
    assert.equal(out.code, "X");
  });
});

describe("frontend/app — strings técnicas visíveis", () => {
  it("não encontra padrões proibidos em literais de UI (exceto comentários e console.*)", () => {
    const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "../../frontend/app");
    /** @type {string[]} */
    const hits = [];

    function walk(dir) {
      for (const name of fs.readdirSync(dir)) {
        const full = path.join(dir, name);
        const st = fs.statSync(full);
        if (st.isDirectory()) {
          if (name === "node_modules" || name === ".next") continue;
          walk(full);
          continue;
        }
        if (!/\.(js|jsx|ts|tsx)$/.test(name)) continue;
        const raw = fs.readFileSync(full, "utf8");
        const withoutBlock = raw.replace(/\/\*[\s\S]*?\*\//g, "");
        const lines = withoutBlock.split(/\r?\n/);
        lines.forEach((line, idx) => {
          const trimmed = line.replace(/\/\/.*$/, "");
          if (/console\.(log|info|warn|error|debug)\s*\(/.test(trimmed)) return;
          if (!FORBIDDEN.test(trimmed)) return;
          if (!/['"`]/.test(trimmed)) return;
          if (/^\s*import\s|process\.env\.|NEXT_PUBLIC_/.test(trimmed)) return;
          hits.push(`${path.relative(root, full)}:${idx + 1}: ${trimmed.trim().slice(0, 140)}`);
        });
      }
    }

    walk(root);
    assert.deepEqual(hits, [], hits.join("\n"));
  });
});

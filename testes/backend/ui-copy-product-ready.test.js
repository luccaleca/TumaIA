import assert from "node:assert/strict";
import { describe, it } from "node:test";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildCloudChatPrompt } from "../../backend/src/services/cloudChatService.js";
import { buildNodeChatLlmPrompt } from "../../backend/src/services/chatNodeLlmLight.js";

/**
 * Expressões de “changelog” / internals proibidas em copy visível.
 * “Antes de publicar” (ordem do fluxo) não entra — só tom de versão antiga / correção.
 */
const FORBIDDEN =
  /\b(não mais|versão anterior|a partir de agora|passou a|deixou de|o arquivo em si|em si não muda|sem \.jpe?g|\.jpg\/\.png|extensão é removida|já grava|já usa isso|corrigid[oa]|correç[aã]o|\bbug\b|simulação wagner|comportamento antigo)\b/i;

describe("copy de produto final", () => {
  it("prompt cloud e Node pedem resposta sem citar bugs/correções", () => {
    const cloud = buildCloudChatPrompt({ question: "oi", nomeFantasia: "Marca" });
    const node = buildNodeChatLlmPrompt({ question: "oi", nomeFantasia: "Marca" });
    for (const p of [cloud, node]) {
      assert.match(p, /Nunca mencione correções, bugs/i);
      assert.match(p, /produto pronto/i);
    }
  });

  it("frontend/app não exibe frases de changelog ou extensão técnica", () => {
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
        withoutBlock.split(/\r?\n/).forEach((line, idx) => {
          const trimmed = line.replace(/\/\/.*$/, "");
          if (/console\.(log|info|warn|error|debug)\s*\(/.test(trimmed)) return;
          if (/^\s*import\s|process\.env\.|src=["'`]/i.test(trimmed)) return;
          if (!FORBIDDEN.test(trimmed)) return;
          if (!/['"`]/.test(trimmed) && !/>[^<]*</.test(trimmed)) return;
          hits.push(`${path.relative(root, full)}:${idx + 1}: ${trimmed.trim().slice(0, 140)}`);
        });
      }
    }

    walk(root);
    assert.deepEqual(hits, [], hits.join("\n"));
  });
});

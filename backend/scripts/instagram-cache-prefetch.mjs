#!/usr/bin/env node
/**
 * Pré-baixa um perfil público para o cache local da demo.
 * Uso: npm run instagram:cache -- <username>
 */
import { spawn } from "node:child_process";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { normalizeInstagramUsername } from "../src/modules/empresas/instagramUsername.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const BACKEND_ROOT = path.resolve(__dirname, "..");
const script = path.join(__dirname, "instagram-instaloader.py");

const raw = process.argv[2] || "";
const username = normalizeInstagramUsername(raw);
if (!username) {
  console.error("Uso: npm run instagram:cache -- <username|@user|url>");
  process.exit(1);
}

const outdir = path.join(BACKEND_ROOT, "data", "instagram-cache", username);
await fs.mkdir(outdir, { recursive: true });

const py = process.env.PYTHON || process.env.PYTHON_PATH || "python";
console.log(`Baixando @${username} → ${outdir}`);

const code = await new Promise((resolve) => {
  const child = spawn(py, [script, username, outdir, "30"], {
    stdio: "inherit",
    windowsHide: true,
  });
  child.on("error", (err) => {
    console.error(err.message);
    resolve(127);
  });
  child.on("close", (c) => resolve(c ?? 1));
});

if (code !== 0) {
  console.error("Falha ao pré-baixar. Confira se o instaloader está instalado: pip install instaloader");
  process.exit(code);
}
console.log(`Cache pronto: backend/data/instagram-cache/${username}/`);
process.exit(0);

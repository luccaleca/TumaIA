import { randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const BACKEND_ROOT = path.resolve(__dirname, "../..");
export const IDENTIDADE_TMP_ROOT = path.join(BACKEND_ROOT, "data", "identidade-tmp");
const TTL_MS = 2 * 60 * 60 * 1000;

/**
 * @param {string} idEmpresa
 */
export function empresaIdentidadeTempDir(idEmpresa) {
  const emp = String(idEmpresa || "").trim();
  return path.join(IDENTIDADE_TMP_ROOT, emp || "_invalid");
}

/**
 * @param {string} idEmpresa
 * @param {string} idTemp
 */
export function identidadeTempItemDir(idEmpresa, idTemp) {
  return path.join(empresaIdentidadeTempDir(idEmpresa), String(idTemp || "").trim());
}

/**
 * Remove todos os temps da empresa (próximo import / cancelamento amplo).
 * @param {string} idEmpresa
 */
export async function clearEmpresaIdentidadeTemp(idEmpresa) {
  const dir = empresaIdentidadeTempDir(idEmpresa);
  await fs.rm(dir, { recursive: true, force: true }).catch(() => {});
}

/**
 * @param {string} idEmpresa
 * @param {string[]} ids
 */
export async function deleteIdentidadeTempIds(idEmpresa, ids) {
  for (const id of ids || []) {
    const clean = String(id || "").trim();
    if (!clean) continue;
    await fs.rm(identidadeTempItemDir(idEmpresa, clean), { recursive: true, force: true }).catch(() => {});
  }
}

/**
 * Apaga temps com mais de 2h.
 */
export async function purgeExpiredIdentidadeTemp(nowMs = Date.now()) {
  let empresas = [];
  try {
    empresas = await fs.readdir(IDENTIDADE_TMP_ROOT);
  } catch {
    return { removed: 0 };
  }
  let removed = 0;
  for (const emp of empresas) {
    const empDir = path.join(IDENTIDADE_TMP_ROOT, emp);
    let items = [];
    try {
      items = await fs.readdir(empDir);
    } catch {
      continue;
    }
    for (const idTemp of items) {
      const metaPath = path.join(empDir, idTemp, "meta.json");
      try {
        const raw = await fs.readFile(metaPath, "utf8");
        const meta = JSON.parse(raw);
        const created = Date.parse(String(meta?.createdAt || ""));
        if (!Number.isFinite(created) || nowMs - created > TTL_MS) {
          await fs.rm(path.join(empDir, idTemp), { recursive: true, force: true });
          removed += 1;
        }
      } catch {
        await fs.rm(path.join(empDir, idTemp), { recursive: true, force: true }).catch(() => {});
        removed += 1;
      }
    }
  }
  return { removed };
}

/**
 * @param {string} idEmpresa
 * @param {{
 *   buffer: Buffer,
 *   mime_type?: string,
 *   nome_arquivo?: string,
 *   legenda?: string,
 * }} input
 */
export async function saveIdentidadeTempImage(idEmpresa, input) {
  await purgeExpiredIdentidadeTemp().catch(() => {});
  const buffer = input?.buffer;
  if (!Buffer.isBuffer(buffer) || !buffer.length) {
    throw new Error("Imagem temporária vazia.");
  }
  const idTemp = randomUUID();
  const dir = identidadeTempItemDir(idEmpresa, idTemp);
  await fs.mkdir(dir, { recursive: true });
  const mime = String(input.mime_type || "image/jpeg").split(";")[0].trim() || "image/jpeg";
  const ext =
    mime.includes("png") ? ".png" : mime.includes("webp") ? ".webp" : ".jpg";
  const filename = `image${ext}`;
  await fs.writeFile(path.join(dir, filename), buffer);
  const meta = {
    id_temp: idTemp,
    mime_type: mime,
    nome_arquivo: String(input.nome_arquivo || filename).slice(0, 200),
    legenda: String(input.legenda || "").trim().slice(0, 1000),
    createdAt: new Date().toISOString(),
    filename,
  };
  await fs.writeFile(path.join(dir, "meta.json"), JSON.stringify(meta), "utf8");

  let thumb_url = null;
  try {
    const thumb = await sharp(buffer)
      .rotate()
      .resize(160, 160, { fit: "cover" })
      .jpeg({ quality: 70 })
      .toBuffer();
    thumb_url = `data:image/jpeg;base64,${thumb.toString("base64")}`;
  } catch {
    if (buffer.length < 180_000) {
      thumb_url = `data:${mime};base64,${buffer.toString("base64")}`;
    }
  }

  return {
    id_temp: idTemp,
    thumb_url,
    legenda: meta.legenda,
    nome_arquivo: meta.nome_arquivo,
    mime_type: mime,
  };
}

/**
 * @param {string} idEmpresa
 * @param {string} idTemp
 * @returns {Promise<{
 *   id_temp: string,
 *   buffer: Buffer,
 *   mime_type: string,
 *   nome_arquivo: string,
 *   legenda: string,
 * } | null>}
 */
export async function readIdentidadeTempImage(idEmpresa, idTemp) {
  const clean = String(idTemp || "").trim();
  if (!clean) return null;
  const dir = identidadeTempItemDir(idEmpresa, clean);
  try {
    const meta = JSON.parse(await fs.readFile(path.join(dir, "meta.json"), "utf8"));
    const created = Date.parse(String(meta?.createdAt || ""));
    if (Number.isFinite(created) && Date.now() - created > TTL_MS) {
      await fs.rm(dir, { recursive: true, force: true }).catch(() => {});
      return null;
    }
    const filename = String(meta.filename || "image.jpg");
    const buffer = await fs.readFile(path.join(dir, filename));
    return {
      id_temp: clean,
      buffer,
      mime_type: String(meta.mime_type || "image/jpeg"),
      nome_arquivo: String(meta.nome_arquivo || filename),
      legenda: String(meta.legenda || "").trim(),
    };
  } catch {
    return null;
  }
}

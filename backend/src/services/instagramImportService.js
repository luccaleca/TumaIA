import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { env } from "../config.js";
import {
  normalizeInstagramUsername,
  parseInstagramPerfilInput,
} from "../modules/empresas/instagramUsername.js";
import { selectRepresentativeInstagramPosts } from "./instagramPostSelect.js";
import {
  clearEmpresaIdentidadeTemp,
  saveIdentidadeTempImage,
} from "./identidadeTempStore.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const BACKEND_ROOT = path.resolve(__dirname, "../..");
const CACHE_ROOT = path.join(BACKEND_ROOT, "data", "instagram-cache");
const INSTALOADER_SCRIPT = path.join(BACKEND_ROOT, "scripts", "instagram-instaloader.py");
const IMAGE_EXTS = new Set([".jpg", ".jpeg", ".png", ".webp"]);

function instaloaderTimeoutMs() {
  const n = Number(env.INSTAGRAM_INSTALOADER_TIMEOUT_MS);
  return Number.isFinite(n) && n >= 5_000 ? n : 15_000;
}

function preferInstagramCache() {
  return env.INSTAGRAM_PREFER_CACHE === true;
}

/**
 * Credenciais Graph: token/ig da conta da empresa primeiro; .env só como fallback.
 * @param {{
 *   accessToken?: string,
 *   igUserId?: string,
 *   connectedUsername?: string,
 *   empresaRow?: Record<string, unknown> | null,
 * }} [opts]
 */
export function resolveInstagramGraphCredentials(opts = {}) {
  const row = opts.empresaRow && typeof opts.empresaRow === "object" ? opts.empresaRow : null;
  const empresaToken = String(
    opts.accessToken ??
      row?.instagram_graph_access_token ??
      row?.instagram_access_token ??
      "",
  ).trim();
  const empresaIg = String(
    opts.igUserId ??
      row?.instagram_business_account_id ??
      row?.instagram_ig_user_id ??
      "",
  ).trim();
  const empresaUser = normalizeInstagramUsername(
    opts.connectedUsername ?? row?.instagram_empresa ?? "",
  );

  if (empresaToken && empresaIg) {
    console.info(
      `[instagram] credencial=empresa ig_user_id=${empresaIg}` +
        (empresaUser ? ` username=@${empresaUser}` : ""),
    );
    return {
      accessToken: empresaToken,
      igUserId: empresaIg,
      connectedUsername: empresaUser,
      source: "empresa",
    };
  }

  const envToken = String(env.INSTAGRAM_GRAPH_ACCESS_TOKEN || "").trim();
  const envIg = String(env.INSTAGRAM_BUSINESS_ACCOUNT_ID || "").trim();
  const envUser = normalizeInstagramUsername(env.INSTAGRAM_CONNECTED_USERNAME || "");
  if (envToken && envIg) {
    // Token da plataforma: /media só se INSTAGRAM_CONNECTED_USERNAME bater com o @ pedido.
    // O @ do cadastro da empresa NÃO autoriza /media desse token.
    console.info(
      `[instagram] credencial=env ig_user_id=${envIg}` +
        (envUser ? ` username=@${envUser}` : " (sem INSTAGRAM_CONNECTED_USERNAME — sem /media)"),
    );
    return {
      accessToken: envToken,
      igUserId: envIg,
      connectedUsername: envUser,
      source: "env",
    };
  }

  return {
    accessToken: "",
    igUserId: "",
    connectedUsername: empresaUser || envUser,
    source: "none",
  };
}

function graphApiVersion() {
  return String(env.INSTAGRAM_GRAPH_API_VERSION || "v21.0").trim() || "v21.0";
}

/**
 * @param {string} username
 */
export function instagramCacheDir(username) {
  const u = normalizeInstagramUsername(username);
  return path.join(CACHE_ROOT, u || "_invalid");
}

/**
 * Monta URL do Business Discovery (nunca /media da conta conectada).
 * @param {string} igUserId — conta conectada (só autentica a chamada)
 * @param {string} username — perfil pedido (fonte da verdade)
 * @param {string} accessToken
 */
export function buildInstagramBusinessDiscoveryUrl(igUserId, username, accessToken) {
  const u = normalizeInstagramUsername(username);
  const id = String(igUserId || "").trim();
  const token = String(accessToken || "").trim();
  if (!u || !id || !token) return null;
  const fields =
    `business_discovery.username(${u}){username,media.limit(30){id,media_type,media_url,thumbnail_url,caption,timestamp,permalink}}`;
  return (
    `https://graph.facebook.com/${graphApiVersion()}/${encodeURIComponent(id)}` +
    `?fields=${encodeURIComponent(fields)}` +
    `&access_token=${encodeURIComponent(token)}`
  );
}

/**
 * True se a URL for GET /{id}/media (feed da conta conectada), e não Business Discovery.
 * @param {string} url
 */
export function isInstagramMeMediaUrl(url) {
  const s = String(url || "");
  if (!s.includes("graph.facebook.com")) return false;
  if (/business_discovery/i.test(s)) return false;
  return /\/media(\?|$)/i.test(s) || /\/me\/media(\?|$)/i.test(s);
}

/**
 * @param {string} username
 * @returns {Promise<Array<{ buffer: Buffer, caption: string, filename: string }>>}
 */
export async function loadInstagramCachePosts(username) {
  const requested = normalizeInstagramUsername(username);
  if (!requested) return [];
  const dir = instagramCacheDir(requested);
  let entries = [];
  try {
    entries = await fs.readdir(dir);
  } catch {
    return [];
  }

  /** @type {Record<string, string>} */
  let captionsByFile = {};
  try {
    const metaRaw = await fs.readFile(path.join(dir, "meta.json"), "utf8");
    const meta = JSON.parse(metaRaw);
    const metaUser = normalizeInstagramUsername(meta?.username);
    // Nunca devolver cache de outro perfil (meta diverge do dir pedido).
    if (metaUser && metaUser !== requested) {
      console.warn(
        `[instagram] cache ignorado: pasta=@${requested} meta=@${metaUser}`,
      );
      return [];
    }
    if (Array.isArray(meta?.posts)) {
      for (const p of meta.posts) {
        const cap = String(p?.caption || "").trim();
        const sc = String(p?.shortcode || "").trim();
        if (sc && cap) captionsByFile[sc] = cap;
      }
    }
    if (meta?.captions && typeof meta.captions === "object") {
      captionsByFile = { ...captionsByFile, ...meta.captions };
    }
  } catch {
    /* sem meta */
  }

  const out = [];
  for (const name of entries.sort()) {
    const ext = path.extname(name).toLowerCase();
    if (!IMAGE_EXTS.has(ext)) continue;
    const buffer = await fs.readFile(path.join(dir, name));
    let caption = "";
    for (const [key, val] of Object.entries(captionsByFile)) {
      if (name.includes(key)) {
        caption = val;
        break;
      }
    }
    out.push({ buffer, caption, filename: name });
  }
  return out;
}

/**
 * @param {string} username
 */
export async function hasInstagramCache(username) {
  const posts = await loadInstagramCachePosts(username);
  return posts.length > 0;
}

/**
 * @param {string} username
 * @param {number} [maxPosts]
 */
export async function fetchInstagramViaInstaloader(username, maxPosts = 30) {
  const u = normalizeInstagramUsername(username);
  if (!u) {
    const err = new Error("Informe um @ ou link válido do Instagram.");
    err.code = "username_invalido";
    throw err;
  }

  const tmpDir = path.join(BACKEND_ROOT, "data", "instagram-tmp", `${u}-${Date.now()}`);
  await fs.mkdir(tmpDir, { recursive: true });

  const py = process.env.PYTHON || process.env.PYTHON_PATH || "python";
  const args = [INSTALOADER_SCRIPT, u, tmpDir, String(maxPosts)];

  try {
    const result = await runProcess(py, args, instaloaderTimeoutMs());
    let parsed = null;
    try {
      const lines = String(result.stdout || "")
        .trim()
        .split(/\r?\n/)
        .filter(Boolean);
      parsed = JSON.parse(lines[lines.length - 1] || "{}");
    } catch {
      parsed = null;
    }
    if (result.code !== 0 || !parsed?.ok) {
      const err = new Error(
        parsed?.message ||
          "Não foi possível ler o perfil no Instagram agora. Use o cache local da demo ou tente de novo.",
      );
      err.code = parsed?.error || "instagram_bloqueou";
      throw err;
    }

    const posts = await readImagesFromDir(tmpDir, parsed);
    if (!posts.length) {
      const err = new Error("Nenhuma imagem encontrada nesse perfil.");
      err.code = "sem_imagens";
      throw err;
    }
    return { username: u, posts };
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
  }
}

/**
 * @param {string} dir
 * @param {Record<string, unknown> | null} meta
 */
async function readImagesFromDir(dir, meta) {
  const captions = {};
  if (Array.isArray(meta?.posts)) {
    for (const p of meta.posts) {
      const sc = String(p?.shortcode || "").trim();
      if (sc) captions[sc] = String(p?.caption || "").trim();
    }
  }
  const names = await fs.readdir(dir);
  const out = [];
  for (const name of names.sort()) {
    const ext = path.extname(name).toLowerCase();
    if (!IMAGE_EXTS.has(ext)) continue;
    const buffer = await fs.readFile(path.join(dir, name));
    let caption = "";
    for (const [key, val] of Object.entries(captions)) {
      if (name.includes(key)) {
        caption = val;
        break;
      }
    }
    out.push({ buffer, caption, filename: name });
  }
  return out;
}

/**
 * @param {string} cmd
 * @param {string[]} args
 * @param {number} timeoutMs
 */
function runProcess(cmd, args, timeoutMs) {
  return new Promise((resolve) => {
    const child = spawn(cmd, args, { windowsHide: true });
    let stdout = "";
    let stderr = "";
    const timer = setTimeout(() => {
      child.kill();
      resolve({ code: 124, stdout, stderr: stderr || "timeout" });
    }, timeoutMs);
    child.stdout.on("data", (d) => {
      stdout += String(d);
    });
    child.stderr.on("data", (d) => {
      stderr += String(d);
    });
    child.on("error", (err) => {
      clearTimeout(timer);
      resolve({ code: 127, stdout, stderr: err.message });
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      resolve({ code: code ?? 1, stdout, stderr });
    });
  });
}

/**
 * Só /media da conta dona do token — quando o @ pedido é exatamente o dela.
 * Nunca use o @ do formulário da empresa se o token for outro (ex.: .env da app).
 * @param {string} username
 * @param {{ fetchImpl?: typeof fetch }} [opts]
 * @returns {Promise<{ username: string, posts: Array<{ buffer: Buffer, caption: string, filename: string }> } | null>}
 */
export async function fetchInstagramOwnMediaIfExactMatch(username, opts = {}) {
  const requested = normalizeInstagramUsername(username);
  const creds = resolveInstagramGraphCredentials(opts);
  // Só o username amarrado às credenciais resolvidas (empresa OAuth ou INSTAGRAM_CONNECTED_USERNAME).
  const connected = normalizeInstagramUsername(creds.connectedUsername || "");
  if (!requested || !connected || requested !== connected) return null;

  const token = creds.accessToken;
  const igUserId = creds.igUserId;
  if (!token || !igUserId) return null;

  const fetchImpl = opts.fetchImpl || fetch;
  const fields = "id,media_type,media_url,thumbnail_url,caption,timestamp";
  const url =
    `https://graph.facebook.com/${graphApiVersion()}/${encodeURIComponent(igUserId)}/media` +
    `?fields=${encodeURIComponent(fields)}&limit=30&access_token=${encodeURIComponent(token)}`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 20_000);
  try {
    const res = await fetchImpl(url, { signal: controller.signal });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) return null;
    const data = Array.isArray(json?.data) ? json.data : [];
    const posts = await downloadMediaItems(data, fetchImpl, controller.signal);
    if (!posts.length) return null;
    return { username: requested, posts };
  } catch (err) {
    console.warn("instagramImport.ownMedia:", err instanceof Error ? err.message : err);
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Business Discovery: perfil pedido é a fonte da verdade.
 * @param {string} username
 * @param {{ fetchImpl?: typeof fetch }} [opts]
 * @returns {Promise<{ username: string, posts: Array<{ buffer: Buffer, caption: string, filename: string }> } | null>}
 */
export async function fetchInstagramViaBusinessDiscovery(username, opts = {}) {
  const requested = normalizeInstagramUsername(username);
  const creds = resolveInstagramGraphCredentials(opts);
  const token = creds.accessToken;
  const igUserId = creds.igUserId;
  if (!requested || !token || !igUserId) return null;

  const url = buildInstagramBusinessDiscoveryUrl(igUserId, requested, token);
  if (!url) return null;

  const fetchImpl = opts.fetchImpl || fetch;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 20_000);
  try {
    const res = await fetchImpl(url, { signal: controller.signal });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      console.warn("instagramImport.discovery:", json?.error?.message || res.status);
      return null;
    }

    const discovery = json?.business_discovery;
    const returnedUser = normalizeInstagramUsername(discovery?.username);
    if (!returnedUser || returnedUser !== requested) {
      const err = new Error(
        `O perfil retornado (@${returnedUser || "?"}) não corresponde ao informado (@${requested}).`,
      );
      err.code = "username_mismatch";
      throw err;
    }

    const media = Array.isArray(discovery?.media?.data) ? discovery.media.data : [];
    const posts = await downloadMediaItems(media, fetchImpl, controller.signal);
    if (!posts.length) return null;
    return { username: returnedUser, posts };
  } catch (err) {
    if (err && typeof err === "object" && err.code === "username_mismatch") throw err;
    console.warn("instagramImport.discovery:", err instanceof Error ? err.message : err);
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * @param {Array<Record<string, unknown>>} media
 * @param {typeof fetch} fetchImpl
 * @param {AbortSignal} signal
 */
async function downloadMediaItems(media, fetchImpl, signal) {
  const out = [];
  for (const item of media) {
    const type = String(item?.media_type || "").toUpperCase();
    if (type === "VIDEO" || type === "REELS") continue;
    const mediaUrl = String(item?.media_url || item?.thumbnail_url || "").trim();
    if (!mediaUrl) continue;
    try {
      const imgRes = await fetchImpl(mediaUrl, { signal });
      if (!imgRes.ok) continue;
      const ab = await imgRes.arrayBuffer();
      const buffer = Buffer.from(ab);
      out.push({
        buffer,
        caption: String(item?.caption || "").trim(),
        filename: `${item.id || randomUUID()}.jpg`,
      });
    } catch {
      /* skip */
    }
    if (out.length >= 30) break;
  }
  return out;
}

/**
 * @deprecated use fetchInstagramViaBusinessDiscovery — mantido só para não quebrar imports antigos.
 */
export async function fetchInstagramViaGraphApi(username, opts = {}) {
  return fetchInstagramViaBusinessDiscovery(username, opts);
}

/**
 * Resolve posts do @ pedido (fonte da verdade):
 * Business Discovery → /media só se @ = dono do token →
 * [cache se INSTAGRAM_PREFER_CACHE] → instaloader → cache.
 * Nunca devolve o feed da conta da app no lugar do @ pesquisado.
 * @param {string} username
 * @param {{
 *   fetchImpl?: typeof fetch,
 *   skipNetwork?: boolean,
 *   preferCache?: boolean,
 *   accessToken?: string,
 *   igUserId?: string,
 *   connectedUsername?: string,
 *   empresaRow?: Record<string, unknown> | null,
 * }} [opts]
 */
export async function resolveInstagramPostsForUsername(username, opts = {}) {
  const requested = normalizeInstagramUsername(username);
  if (!requested) {
    return { ok: false, error: "Informe um @ ou link válido do Instagram.", status: 400 };
  }

  const graphOpts = {
    fetchImpl: opts.fetchImpl,
    accessToken: opts.accessToken,
    igUserId: opts.igUserId,
    connectedUsername: opts.connectedUsername,
    empresaRow: opts.empresaRow,
  };

  /** @type {Array<{ buffer: Buffer, caption: string, filename: string }>} */
  let rawPosts = [];
  let fonte = "";
  let resolvedUsername = requested;
  const usePreferCache = opts.preferCache === true || preferInstagramCache();

  async function tryCache() {
    const cached = await loadInstagramCachePosts(requested);
    if (!cached.length) return false;
    rawPosts = cached;
    resolvedUsername = requested;
    fonte = "cache";
    return true;
  }

  if (!opts.skipNetwork) {
    try {
      const discovery = await fetchInstagramViaBusinessDiscovery(requested, graphOpts);
      if (discovery?.posts?.length) {
        if (discovery.username !== requested) {
          return {
            ok: false,
            status: 409,
            error: `O perfil retornado (@${discovery.username}) não corresponde ao informado (@${requested}).`,
          };
        }
        rawPosts = discovery.posts;
        resolvedUsername = discovery.username;
        fonte = "business_discovery";
      }
    } catch (err) {
      if (err && typeof err === "object" && err.code === "username_mismatch") {
        return {
          ok: false,
          status: 409,
          error: err instanceof Error ? err.message : "Username do Instagram não confere.",
        };
      }
      /* cai para próximo */
    }

    // /media só se o @ pedido for o dono do token Graph (nunca o feed da app por coincidência de texto).
    if (!rawPosts.length) {
      const own = await fetchInstagramOwnMediaIfExactMatch(requested, graphOpts);
      if (own?.posts?.length && own.username === requested) {
        rawPosts = own.posts;
        resolvedUsername = own.username;
        fonte = "graph_own";
      }
    }

    if (!rawPosts.length && usePreferCache) {
      await tryCache();
    }

    if (!rawPosts.length) {
      try {
        const loaded = await fetchInstagramViaInstaloader(requested);
        rawPosts = loaded.posts;
        resolvedUsername = loaded.username;
        fonte = "instaloader";
        const cacheDir = instagramCacheDir(requested);
        await fs.mkdir(cacheDir, { recursive: true });
        const metaPosts = [];
        for (let i = 0; i < rawPosts.length; i++) {
          const p = rawPosts[i];
          const name = `post_${String(i + 1).padStart(2, "0")}${path.extname(p.filename) || ".jpg"}`;
          await fs.writeFile(path.join(cacheDir, name), p.buffer);
          metaPosts.push({ shortcode: `post_${i + 1}`, caption: p.caption });
          p.filename = name;
        }
        await fs.writeFile(
          path.join(cacheDir, "meta.json"),
          JSON.stringify({ ok: true, username: requested, posts: metaPosts }, null, 2),
          "utf8",
        );
      } catch {
        /* cache */
      }
    }
  }

  if (!rawPosts.length) {
    await tryCache();
  }

  if (resolvedUsername !== requested) {
    return {
      ok: false,
      status: 409,
      error: `O perfil retornado (@${resolvedUsername}) não corresponde ao informado (@${requested}).`,
    };
  }

  if (!rawPosts.length) {
    return {
      ok: false,
      status: 404,
      error: `Não encontramos posts para @${requested}. Confira o @ e tente novamente.`,
    };
  }

  return { ok: true, username: resolvedUsername, fonte, posts: rawPosts };
}

/**
 * Importa posts do Instagram para temp local (não grava em midia/storage).
 * @param {import("@supabase/supabase-js").SupabaseClient} _supabase
 * @param {string} idEmpresa
 * @param {string} _idUsuario
 * @param {{ perfil: string, empresaRow?: Record<string, unknown> | null, fetchImpl?: typeof fetch }} input
 */
export async function importInstagramProfileForIdentidade(_supabase, idEmpresa, _idUsuario, input) {
  const parsedPerfil = parseInstagramPerfilInput(input?.perfil);
  if (!parsedPerfil.ok) {
    return { ok: false, status: 400, error: parsedPerfil.error };
  }
  const username = parsedPerfil.username;

  const resolved = await resolveInstagramPostsForUsername(username, {
    fetchImpl: input?.fetchImpl,
    skipNetwork: input?.skipNetwork === true,
    preferCache: input?.preferCache,
    accessToken: input?.accessToken,
    igUserId: input?.igUserId,
    connectedUsername:
      input?.connectedUsername ?? input?.empresaRow?.instagram_empresa,
    empresaRow: input?.empresaRow,
  });
  if (!resolved.ok) {
    return { ok: false, status: resolved.status || 500, error: resolved.error };
  }

  const rawPosts = resolved.posts;
  const fonte = resolved.fonte;

  // Limpa temps anteriores desta empresa e grava só os selecionáveis.
  await clearEmpresaIdentidadeTemp(idEmpresa);

  const localIds = rawPosts.map((_, i) => `sel-${i}`);
  const selection = await selectRepresentativeInstagramPosts(
    rawPosts.map((p, i) => ({ id: localIds[i], buffer: p.buffer })),
  );
  const keepLocal = new Set([...selection.sugeridos, ...selection.todos].slice(0, 30));
  const orderLocal = [
    ...selection.sugeridos,
    ...selection.todos.filter((id) => !selection.sugeridos.includes(id)),
  ].filter((id) => keepLocal.has(id));

  const posts = [];
  /** @type {Map<string, string>} */
  const localToTemp = new Map();
  for (const localId of orderLocal) {
    const idx = Number(String(localId).replace("sel-", ""));
    const raw = rawPosts[idx];
    if (!raw) continue;
    const mime =
      String(raw.filename || "").toLowerCase().endsWith(".png")
        ? "image/png"
        : String(raw.filename || "").toLowerCase().endsWith(".webp")
          ? "image/webp"
          : "image/jpeg";
    const saved = await saveIdentidadeTempImage(idEmpresa, {
      buffer: raw.buffer,
      mime_type: mime,
      nome_arquivo: raw.filename || `post_${idx + 1}.jpg`,
      legenda: raw.caption || "",
    });
    localToTemp.set(localId, saved.id_temp);
    posts.push({
      id_temp: saved.id_temp,
      thumb_url: saved.thumb_url,
      legenda: saved.legenda,
    });
  }

  const sugeridos = selection.sugeridos
    .map((t) => localToTemp.get(t))
    .filter(Boolean)
    .slice(0, 5);

  return {
    ok: true,
    status: 200,
    username,
    fonte,
    posts,
    sugeridos,
  };
}

export { normalizeInstagramUsername, parseInstagramPerfilInput, CACHE_ROOT };

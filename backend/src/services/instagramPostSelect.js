import { createHash } from "node:crypto";
import sharp from "sharp";

const MIN_SIDE_PX = 400;
const THUMB = 32;
const HIST_BINS = 8;
const FEATURE_LEN = HIST_BINS * 3 + 2;

/**
 * @param {Buffer} buffer
 * @returns {Promise<{
 *   ok: true,
 *   width: number,
 *   height: number,
 *   hash: string,
 *   feature: Float64Array,
 * } | { ok: false, reason: string }>}
 */
export async function analyzeImageBufferForSelect(buffer) {
  if (!Buffer.isBuffer(buffer) || !buffer.length) {
    return { ok: false, reason: "buffer_vazio" };
  }
  let meta;
  let raw;
  try {
    meta = await sharp(buffer).rotate().metadata();
    const w = Number(meta.width) || 0;
    const h = Number(meta.height) || 0;
    if (w < MIN_SIDE_PX || h < MIN_SIDE_PX) {
      return { ok: false, reason: "muito_pequena" };
    }
    const { data, info } = await sharp(buffer)
      .rotate()
      .resize(THUMB, THUMB, { fit: "fill" })
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });
    raw = { data, info };
  } catch {
    return { ok: false, reason: "nao_imagem" };
  }

  const feature = featureFromRgba(raw.data, raw.info.width * raw.info.height);
  const hash = createHash("sha1").update(raw.data).digest("hex").slice(0, 16);
  return {
    ok: true,
    width: Number(meta.width) || 0,
    height: Number(meta.height) || 0,
    hash,
    feature,
  };
}

/**
 * @param {Buffer} rgba
 * @param {number} pixels
 */
function featureFromRgba(rgba, pixels) {
  const hist = new Float64Array(HIST_BINS * 3);
  let brightness = 0;
  const n = Math.max(1, pixels);
  for (let i = 0; i < pixels; i++) {
    const o = i * 4;
    const r = rgba[o];
    const g = rgba[o + 1];
    const b = rgba[o + 2];
    hist[bin(r)] += 1;
    hist[HIST_BINS + bin(g)] += 1;
    hist[HIST_BINS * 2 + bin(b)] += 1;
    brightness += (r + g + b) / (3 * 255);
  }
  for (let i = 0; i < hist.length; i++) hist[i] /= n;
  brightness /= n;
  const out = new Float64Array(FEATURE_LEN);
  out.set(hist, 0);
  out[HIST_BINS * 3] = brightness;
  out[HIST_BINS * 3 + 1] = 1; // placeholder aspect; preenchido pelo caller se quiser
  return out;
}

function bin(channel) {
  return Math.min(HIST_BINS - 1, Math.floor((Number(channel) / 256) * HIST_BINS));
}

function dist2(a, b) {
  let s = 0;
  for (let i = 0; i < a.length; i++) {
    const d = a[i] - b[i];
    s += d * d;
  }
  return s;
}

/**
 * k-means simples (k-means++ leve).
 * @param {Float64Array[]} vectors
 * @param {number} k
 * @param {number} [iters]
 * @returns {number[]} cluster index por vetor
 */
export function kMeansCluster(vectors, k, iters = 12) {
  const n = vectors.length;
  const kk = Math.max(1, Math.min(k, n));
  if (n === 0) return [];
  if (kk === 1) return Array(n).fill(0);

  /** @type {Float64Array[]} */
  const centroids = [];
  centroids.push(Float64Array.from(vectors[0]));
  while (centroids.length < kk) {
    let bestIdx = 0;
    let bestDist = -1;
    for (let i = 0; i < n; i++) {
      let minD = Infinity;
      for (const c of centroids) minD = Math.min(minD, dist2(vectors[i], c));
      if (minD > bestDist) {
        bestDist = minD;
        bestIdx = i;
      }
    }
    centroids.push(Float64Array.from(vectors[bestIdx]));
  }

  let labels = Array(n).fill(0);
  for (let iter = 0; iter < iters; iter++) {
    for (let i = 0; i < n; i++) {
      let best = 0;
      let bestD = Infinity;
      for (let c = 0; c < kk; c++) {
        const d = dist2(vectors[i], centroids[c]);
        if (d < bestD) {
          bestD = d;
          best = c;
        }
      }
      labels[i] = best;
    }
    const sums = Array.from({ length: kk }, () => new Float64Array(FEATURE_LEN));
    const counts = Array(kk).fill(0);
    for (let i = 0; i < n; i++) {
      const c = labels[i];
      counts[c] += 1;
      const v = vectors[i];
      for (let j = 0; j < FEATURE_LEN; j++) sums[c][j] += v[j];
    }
    for (let c = 0; c < kk; c++) {
      if (!counts[c]) continue;
      for (let j = 0; j < FEATURE_LEN; j++) centroids[c][j] = sums[c][j] / counts[c];
    }
  }
  return labels;
}

/** Quantidade alvo de posts representativos para análise de marca. */
export const SELECT_REPRESENTATIVE_TARGET = 12;

/**
 * Escolhe até ~12 imagens representativas (diversidade via k-means).
 * @param {Array<{ id: string, buffer: Buffer }>} items
 * @param {{ max?: number }} [opts]
 * @returns {Promise<{
 *   sugeridos: string[],
 *   todos: string[],
 *   descartados: Array<{ id: string, reason: string }>,
 * }>}
 */
export async function selectRepresentativeInstagramPosts(items, opts = {}) {
  const maxSuggest = Math.min(
    SELECT_REPRESENTATIVE_TARGET,
    Math.max(1, Number(opts.max) || SELECT_REPRESENTATIVE_TARGET),
  );
  const analyzed = [];
  const descartados = [];
  const seenHash = new Set();

  for (const item of items) {
    const id = String(item?.id || "").trim();
    if (!id || !item?.buffer) {
      descartados.push({ id: id || "?", reason: "invalido" });
      continue;
    }
    const info = await analyzeImageBufferForSelect(item.buffer);
    if (!info.ok) {
      descartados.push({ id, reason: info.reason });
      continue;
    }
    if (seenHash.has(info.hash)) {
      descartados.push({ id, reason: "duplicada" });
      continue;
    }
    seenHash.add(info.hash);
    const aspect = info.width && info.height ? info.width / info.height : 1;
    info.feature[FEATURE_LEN - 1] = Math.min(2, Math.max(0.5, aspect));
    analyzed.push({ id, feature: info.feature });
  }

  const todos = analyzed.map((a) => a.id);
  if (!analyzed.length) {
    return { sugeridos: [], todos: [], descartados };
  }

  const k = Math.min(maxSuggest, analyzed.length);
  const labels = kMeansCluster(
    analyzed.map((a) => a.feature),
    k,
  );
  const clusters = Array.from({ length: k }, () => /** @type {number[]} */ ([]));
  for (let i = 0; i < analyzed.length; i++) {
    clusters[labels[i]].push(i);
  }

  const ranked = clusters
    .map((idxs, clusterId) => ({ clusterId, idxs, size: idxs.length }))
    .filter((c) => c.size > 0)
    .sort((a, b) => b.size - a.size);

  const sugeridos = [];
  const used = new Set();

  // 1º: um representante por cluster (diversidade).
  for (const cluster of ranked) {
    if (sugeridos.length >= maxSuggest) break;
    let bestIdx = cluster.idxs[0];
    let bestD = Infinity;
    const members = cluster.idxs.map((i) => analyzed[i].feature);
    const center = new Float64Array(FEATURE_LEN);
    for (const f of members) {
      for (let j = 0; j < FEATURE_LEN; j++) center[j] += f[j];
    }
    for (let j = 0; j < FEATURE_LEN; j++) center[j] /= members.length;
    for (const i of cluster.idxs) {
      const d = dist2(analyzed[i].feature, center);
      if (d < bestD) {
        bestD = d;
        bestIdx = i;
      }
    }
    const id = analyzed[bestIdx].id;
    if (!used.has(id)) {
      used.add(id);
      sugeridos.push(id);
    }
  }

  // 2º: completa até maxSuggest com itens restantes (ordem de cluster).
  if (sugeridos.length < maxSuggest) {
    for (const cluster of ranked) {
      for (const i of cluster.idxs) {
        if (sugeridos.length >= maxSuggest) break;
        const id = analyzed[i].id;
        if (used.has(id)) continue;
        used.add(id);
        sugeridos.push(id);
      }
      if (sugeridos.length >= maxSuggest) break;
    }
  }

  return { sugeridos, todos, descartados };
}

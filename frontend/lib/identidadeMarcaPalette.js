/**
 * Helpers puros da paleta / merge de marca (sem fetch). Espelháveis em testes Node.
 */

const HEX_RE = /^#([0-9A-Fa-f]{6}|[0-9A-Fa-f]{3})$/;

export const CORES_ADICIONAIS_MAX = 4;
export const PALETA_CORES_MAX = 6;

/** @param {unknown} v */
export function normalizeHexColor(v) {
  if (v == null) return null;
  let s = String(v).trim();
  if (!s) return null;
  if (!s.startsWith("#")) s = `#${s}`;
  if (!HEX_RE.test(s)) return null;
  if (s.length === 4) {
    const r = s[1];
    const g = s[2];
    const b = s[3];
    s = `#${r}${r}${g}${g}${b}${b}`;
  }
  return s.toUpperCase();
}

/** @param {unknown} hex */
export function isValidHexRrggbb(hex) {
  return Boolean(normalizeHexColor(hex));
}

/** @param {unknown} raw */
export function normalizeCoresAdicionaisList(raw) {
  const list = Array.isArray(raw) ? raw : [];
  const out = [];
  for (const item of list) {
    const hex = normalizeHexColor(item);
    if (!hex || out.includes(hex)) continue;
    out.push(hex);
    if (out.length >= CORES_ADICIONAIS_MAX) break;
  }
  return out;
}

/**
 * @param {Record<string, unknown> | null | undefined} dados
 * @returns {string[]}
 */
export function paletteFromDados(dados) {
  const d = dados && typeof dados === "object" ? dados : {};
  const out = [];
  for (const raw of [d.cor_primaria, d.cor_secundaria, ...(Array.isArray(d.cores_adicionais) ? d.cores_adicionais : [])]) {
    const hex = normalizeHexColor(raw);
    if (!hex || out.includes(hex)) continue;
    out.push(hex);
    if (out.length >= PALETA_CORES_MAX) break;
  }
  return out;
}

/**
 * @param {string[]} palette
 * @param {Record<string, unknown>} [dados]
 */
export function dadosFromPalette(palette, dados = {}) {
  const clean = [];
  for (const item of Array.isArray(palette) ? palette : []) {
    const hex = normalizeHexColor(item);
    if (!hex || clean.includes(hex)) continue;
    clean.push(hex);
    if (clean.length >= PALETA_CORES_MAX) break;
  }
  return {
    ...dados,
    cor_primaria: clean[0] || "",
    cor_secundaria: clean[1] || "",
    cores_adicionais: clean.slice(2),
  };
}

/** @param {string[]} palette @param {string} hex */
export function addCorNaPaleta(palette, hex) {
  const list = Array.isArray(palette) ? [...palette] : [];
  if (list.length >= PALETA_CORES_MAX) return list;
  const n = normalizeHexColor(hex);
  if (!n || list.includes(n)) return list;
  list.push(n);
  return list;
}

/** @param {string[]} palette @param {number} index */
export function removeCorDaPaleta(palette, index) {
  const list = Array.isArray(palette) ? [...palette] : [];
  const i = Number(index);
  if (!Number.isInteger(i) || i < 0 || i >= list.length) return list;
  list.splice(i, 1);
  return list;
}

/** @param {string[]} palette @param {number} index @param {string} hex */
export function setCorNaPaleta(palette, index, hex) {
  const list = Array.isArray(palette) ? [...palette] : [];
  const i = Number(index);
  const n = normalizeHexColor(hex);
  if (!Number.isInteger(i) || i < 0 || i >= list.length || !n) return list;
  if (list.some((c, idx) => idx !== i && c === n)) return list;
  list[i] = n;
  return list;
}

/** @param {string[]} palette @param {number} index */
export function setCorPrincipalNaPaleta(palette, index) {
  const list = Array.isArray(palette) ? [...palette] : [];
  const i = Number(index);
  if (!Number.isInteger(i) || i <= 0 || i >= list.length) return list;
  const [item] = list.splice(i, 1);
  list.unshift(item);
  return list;
}

/** @param {string[]} palette @param {number} from @param {number} to */
export function moveCorNaPaleta(palette, from, to) {
  const list = Array.isArray(palette) ? [...palette] : [];
  const a = Number(from);
  const b = Number(to);
  if (!Number.isInteger(a) || !Number.isInteger(b)) return list;
  if (a < 0 || b < 0 || a >= list.length || b >= list.length || a === b) return list;
  const [item] = list.splice(a, 1);
  list.splice(b, 0, item);
  return list;
}

/** @param {string} hex */
export function nomeAproximadoDaCor(hex) {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || "").trim());
  if (!m) return "";
  const n = parseInt(m[1], 16);
  const r = ((n >> 16) & 255) / 255;
  const g = ((n >> 8) & 255) / 255;
  const b = (n & 255) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  const d = max - min;
  const s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));
  let h = 0;
  if (d !== 0) {
    if (max === r) h = ((g - b) / d) % 6;
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h = (h * 60 + 360) % 360;
  }
  if (l < 0.1) return "preto";
  if (l > 0.93) return "branco";
  if (s < 0.12) return l < 0.35 ? "cinza escuro" : l > 0.7 ? "cinza claro" : "cinza";
  if (h >= 20 && h < 60 && l > 0.8) return "creme";
  let base;
  if (h < 15 || h >= 345) base = "vermelho";
  else if (h < 40) base = l < 0.4 ? "marrom" : "laranja";
  else if (h < 65) base = "amarelo";
  else if (h < 90) base = "verde-limão";
  else if (h < 165) base = "verde";
  else if (h < 195) base = "verde-água";
  else if (h < 255) base = "azul";
  else if (h < 290) base = "roxo";
  else base = "rosa";
  if (base === "marrom") return l < 0.2 ? "marrom escuro" : "marrom";
  return l < 0.25 ? `${base} escuro` : l > 0.75 ? `${base} claro` : base;
}

/** @param {unknown} text */
export function chipsFromCommaText(text) {
  return String(text ?? "")
    .split(/[,;|/]+/)
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(0, 24);
}

/** @param {string[]} chips */
export function commaTextFromChips(chips) {
  return (Array.isArray(chips) ? chips : [])
    .map((s) => String(s || "").trim())
    .filter(Boolean)
    .join(", ");
}

const MERGE_TEXT_KEYS = [
  "sobre_empresa",
  "segmento",
  "tom_voz",
  "estilo_visual",
  "assinatura_visual",
  "variacoes_campanha",
  "regras_repeticao",
  "estrategia_cor_campanha",
  "evitar",
  "publico",
  "exemplo_frase_marca",
];

/**
 * Merge pós-reanálise (puro).
 * @param {Record<string, unknown>} current
 * @param {Record<string, unknown>} sugestao
 * @param {{ mode?: 'manter' | 'substituir', lockedFields?: Set<string> | string[] }} [opts]
 */
export function mergeIdentidadeAposReanalise(current, sugestao, opts = {}) {
  const mode = opts.mode === "substituir" ? "substituir" : "manter";
  const locked =
    opts.lockedFields instanceof Set
      ? opts.lockedFields
      : new Set(Array.isArray(opts.lockedFields) ? opts.lockedFields : []);
  const base = current && typeof current === "object" ? { ...current } : {};
  const sug = sugestao && typeof sugestao === "object" ? sugestao : {};
  const logo = base.id_midia_logo ?? null;

  if (mode === "substituir") {
    const next = { ...base };
    for (const key of MERGE_TEXT_KEYS) {
      const v = String(sug[key] ?? "").trim();
      if (v) next[key] = v;
    }
    next.cor_primaria = normalizeHexColor(sug.cor_primaria) || "";
    next.cor_secundaria = normalizeHexColor(sug.cor_secundaria) || "";
    next.cores_adicionais = normalizeCoresAdicionaisList(sug.cores_adicionais);
    if (Array.isArray(sug.layouts) && sug.layouts.length) next.layouts = sug.layouts;
    if (sug.kit_visual) next.kit_visual = sug.kit_visual;
    next.id_midia_logo = logo;
    return next;
  }

  const out = { ...base };
  for (const key of MERGE_TEXT_KEYS) {
    if (locked.has(key)) continue;
    const next = String(sug[key] ?? "").trim();
    if (!next) continue;
    if (!String(out[key] ?? "").trim()) out[key] = next;
  }
  if (
    !locked.has("cor_primaria") &&
    !locked.has("cor_secundaria") &&
    !locked.has("cores_adicionais")
  ) {
    const pal = paletteFromDados({
      cor_primaria: sug.cor_primaria || out.cor_primaria,
      cor_secundaria: sug.cor_secundaria || out.cor_secundaria,
      cores_adicionais: [
        ...(Array.isArray(out.cores_adicionais) ? out.cores_adicionais : []),
        ...(Array.isArray(sug.cores_adicionais) ? sug.cores_adicionais : []),
      ],
    });
    const mapped = dadosFromPalette(pal, out);
    out.cor_primaria = mapped.cor_primaria;
    out.cor_secundaria = mapped.cor_secundaria;
    out.cores_adicionais = mapped.cores_adicionais;
  }
  if (!locked.has("layouts") && Array.isArray(sug.layouts) && sug.layouts.length && !(out.layouts || []).length) {
    out.layouts = sug.layouts;
  }
  if (!locked.has("kit_visual") && sug.kit_visual && !out.kit_visual) {
    out.kit_visual = sug.kit_visual;
  }
  out.id_midia_logo = logo;
  return out;
}

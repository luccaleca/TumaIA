import { assignRankedPalette } from "../../lib/brandColorScore.js";
import {
  extractCoresMarcaFromLlm,
  mergeBrandPaletteSources,
  sanitizeEstiloVisualText,
  sanitizeIdentidadeLlmOutput,
} from "./identidadeAnaliseLlm.js";

/** Nome fixo do contexto de identidade (um por empresa). */
export const IDENTIDADE_CONTEXTO_NOME = "Identidade da marca";
export const IDENTIDADE_TIPO = "identidade_marca";

/** Sugestão padrão quando «Evitar» está vazio — usada no prompt de imagem. */
export const EVITAR_PADRAO_IMAGEM =
  "Clipart genérico; textos ilegíveis ou distorcidos; layout copiado de posts antigos; cores fora da paleta da marca.";

const HEX_RE = /^#([0-9A-Fa-f]{6}|[0-9A-Fa-f]{3})$/;

function normalizeIdentityText(v, maxLen = 800) {
  return String(v ?? "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, maxLen);
}

function compactPromptText(v, maxLen = 180) {
  const s = normalizeIdentityText(v, maxLen + 20)
    .replace(/[•·]+/g, "; ")
    .replace(/\s*;\s*/g, "; ")
    .replace(/\s*,\s*/g, ", ");
  if (!s) return "";
  return s.length > maxLen ? `${s.slice(0, maxLen - 1)}…` : s;
}

/**
 * @param {unknown} v
 * @returns {string | null}
 */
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

export const CORES_ADICIONAIS_MAX = 4;

/**
 * @param {unknown} raw
 * @returns {string[]}
 */
export function normalizeCoresAdicionais(raw) {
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
 * @param {Record<string, unknown>} dados
 * @returns {string[]}
 */
export function allBrandColorsFromIdentidade(dados) {
  const d = normalizeIdentidadeDados(dados || {});
  const seen = new Set();
  const out = [];
  for (const hex of [d.cor_primaria, d.cor_secundaria, ...d.cores_adicionais]) {
    if (!hex || seen.has(hex)) continue;
    seen.add(hex);
    out.push(hex);
  }
  return out;
}

/**
 * @param {Record<string, unknown> | null | undefined} row — linha contexto_empresa
 */
export function isIdentidadeMarcaContexto(row) {
  if (!row || typeof row !== "object") return false;
  const schema = row.schema_json;
  const dados = row.dados_json;
  if (schema && typeof schema === "object" && schema.tipo === IDENTIDADE_TIPO) return true;
  if (dados && typeof dados === "object" && dados.tipo === IDENTIDADE_TIPO) return true;
  const nome = String(row.nome ?? "")
    .trim()
    .toLowerCase();
  return nome === IDENTIDADE_CONTEXTO_NOME.toLowerCase();
}

function normalizePapelAgente(v, maxLen = 12000) {
  return String(v ?? "")
    .replace(/\r\n/g, "\n")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{4,}/g, "\n\n\n")
    .trim()
    .slice(0, maxLen);
}

/**
 * @param {unknown} raw
 * @returns {Array<{ nome: string, descricao: string, espacos_texto: string[] }>}
 */
export function normalizeLayoutsIdentidade(raw) {
  const list = Array.isArray(raw) ? raw : [];
  const out = [];
  for (const item of list) {
    if (!item || typeof item !== "object") continue;
    const nome = String(item.nome ?? item.name ?? "").trim().slice(0, 80);
    const descricao = String(item.descricao ?? item.description ?? "").trim().slice(0, 400);
    const espacos = Array.isArray(item.espacos_texto)
      ? item.espacos_texto
      : Array.isArray(item.espacos)
        ? item.espacos
        : [];
    const espacos_texto = espacos
      .map((x) => String(x ?? "").trim().slice(0, 60))
      .filter(Boolean)
      .slice(0, 8);
    if (!nome && !descricao) continue;
    out.push({
      nome: nome || "Layout",
      descricao,
      espacos_texto,
    });
    if (out.length >= 4) break;
  }
  return out;
}

const TIPOGRAFIA_CATEGORIAS = new Set(["serif", "sans-serif", "script", "display"]);

/** Fallbacks por estilo — nunca deixar tipografia vazia. */
const TIPOGRAFIA_POR_CATEGORIA = {
  "sans-serif": {
    escolhida: "Inter",
    sugestoes: [
      { google_font: "Inter", motivo: "moderna e legível" },
      { google_font: "Montserrat", motivo: "próxima de marcas limpas" },
      { google_font: "Poppins", motivo: "amigável e clara" },
    ],
  },
  serif: {
    escolhida: "Playfair Display",
    sugestoes: [
      { google_font: "Playfair Display", motivo: "clássica e elegante" },
      { google_font: "Lora", motivo: "serif legível" },
      { google_font: "Merriweather", motivo: "tradicional" },
    ],
  },
  display: {
    escolhida: "Oswald",
    sugestoes: [
      { google_font: "Oswald", motivo: "impacto em títulos" },
      { google_font: "Bebas Neue", motivo: "cardápio e promoção" },
      { google_font: "Anton", motivo: "chamadas fortes" },
    ],
  },
  script: {
    escolhida: "Pacifico",
    sugestoes: [
      { google_font: "Pacifico", motivo: "manuscrita amigável" },
      { google_font: "Great Vibes", motivo: "elegante" },
      { google_font: "Dancing Script", motivo: "casual" },
    ],
  },
};

/**
 * @param {string} text
 */
function inferTipografiaCategoria(text) {
  const t = String(text || "").toLowerCase();
  if (/script|cursiv|manuscrit|caligraf/.test(t)) return "script";
  if (/serif|clássic|classic|elegante|tradicional|playfair|times/.test(t)) return "serif";
  if (/display|impacto|condensad|bebas|oswald|cardápio|cardapio|promo/.test(t)) return "display";
  if (/moderna|sans|limpo|minimal|inter|montserrat|poppins|grotesk/.test(t)) return "sans-serif";
  return "sans-serif";
}

/**
 * @param {unknown} raw
 * @returns {{ google_font: string, motivo: string }[]}
 */
function normalizeTipografiaSugestoes(raw, max = 3) {
  const list = Array.isArray(raw) ? raw : [];
  const out = [];
  for (const item of list) {
    if (!item) continue;
    if (typeof item === "string") {
      const font = item.trim().slice(0, 80);
      if (!font) continue;
      out.push({ google_font: font, motivo: "" });
    } else if (typeof item === "object") {
      const google_font = String(item.google_font ?? item.font ?? item.nome ?? "").trim().slice(0, 80);
      if (!google_font) continue;
      out.push({
        google_font,
        motivo: String(item.motivo ?? item.reason ?? "").trim().slice(0, 120),
      });
    }
    if (out.length >= max) break;
  }
  return out;
}

/**
 * Tipografia nunca vazia. Aceita string legada ou objeto novo.
 * @param {unknown} raw
 */
export function normalizeTipografiaIdentidade(raw) {
  if (typeof raw === "string") {
    const descricao = raw.trim().slice(0, 200);
    if (!descricao) {
      const fb = TIPOGRAFIA_POR_CATEGORIA["sans-serif"];
      return {
        descricao: "Sans-serif moderna e legível",
        categoria: "sans-serif",
        peso: "bold",
        caixa: "normal",
        sugestoes: fb.sugestoes,
        escolhida: fb.escolhida,
        confianca: "baixa",
      };
    }
    const categoria = inferTipografiaCategoria(descricao);
    const fb = TIPOGRAFIA_POR_CATEGORIA[categoria] || TIPOGRAFIA_POR_CATEGORIA["sans-serif"];
    return {
      descricao,
      categoria,
      peso: /bold|negrito|extra/.test(descricao.toLowerCase()) ? "bold" : "regular",
      caixa: /caixa alta|uppercase|caps/.test(descricao.toLowerCase()) ? "alta" : "normal",
      sugestoes: fb.sugestoes,
      escolhida: fb.escolhida,
      confianca: "baixa",
    };
  }

  const src = raw && typeof raw === "object" ? raw : {};
  let categoria = String(src.categoria ?? "").trim().toLowerCase();
  if (!TIPOGRAFIA_CATEGORIAS.has(categoria)) {
    categoria = inferTipografiaCategoria(
      `${src.descricao || ""} ${src.escolhida || ""} ${src.categoria || ""}`,
    );
  }
  const fb = TIPOGRAFIA_POR_CATEGORIA[categoria] || TIPOGRAFIA_POR_CATEGORIA["sans-serif"];
  let sugestoes = normalizeTipografiaSugestoes(src.sugestoes);
  if (!sugestoes.length) sugestoes = fb.sugestoes.slice();
  let escolhida = String(src.escolhida ?? src.google_font ?? "").trim().slice(0, 80);
  if (!escolhida) escolhida = sugestoes[0]?.google_font || fb.escolhida;
  const descricao =
    String(src.descricao ?? "").trim().slice(0, 200) ||
    `${escolhida}, ${categoria}`;
  let confianca = String(src.confianca ?? "").trim().toLowerCase();
  if (!["alta", "media", "média", "baixa"].includes(confianca)) confianca = "media";
  if (confianca === "média") confianca = "media";

  return {
    descricao,
    categoria,
    peso: String(src.peso ?? "bold").trim().slice(0, 40) || "bold",
    caixa: String(src.caixa ?? "normal").trim().slice(0, 40) || "normal",
    sugestoes: sugestoes.slice(0, 3),
    escolhida,
    confianca,
  };
}

/** Texto curto da tipografia (prompts / UI legada). */
export function tipografiaComoTexto(tip) {
  const t = normalizeTipografiaIdentidade(tip);
  if (t.escolhida && t.descricao) return `${t.escolhida} — ${t.descricao}`.slice(0, 200);
  return t.escolhida || t.descricao || "Inter";
}

/**
 * Estilo das fotos estruturado. Aceita string legada.
 * @param {unknown} raw
 */
export function normalizeEstiloFotoIdentidade(raw) {
  if (typeof raw === "string") {
    const resumo = raw.trim().slice(0, 240);
    return {
      resumo: resumo || "Fotos do produto em destaque, luz natural",
      enquadramento: /close|aproxima|detalhe/i.test(resumo) ? "Close" : "",
      angulo: "",
      iluminacao: /luz natural|natural/i.test(resumo) ? "Luz natural" : "",
      fundo: /fundo claro|branco/i.test(resumo) ? "Fundo claro" : "",
      temperatura_cor: "",
      presenca: /sem pessoa|produto só|sem gente/i.test(resumo) ? "Sem pessoas" : "",
      edicao_filtros: /fiéis|sem filtro|cores reais/i.test(resumo) ? "Cores fiéis" : "",
      graficos_sobrepostos: /logo/i.test(resumo) ? "Logo no canto" : "",
      confianca: resumo ? "media" : "baixa",
    };
  }

  const src = raw && typeof raw === "object" ? raw : {};
  let confianca = String(src.confianca ?? "").trim().toLowerCase();
  if (confianca === "média") confianca = "media";
  if (!["alta", "media", "baixa"].includes(confianca)) confianca = "media";

  const out = {
    resumo: String(src.resumo ?? "").trim().slice(0, 240),
    enquadramento: String(src.enquadramento ?? "").trim().slice(0, 80),
    angulo: String(src.angulo ?? "").trim().slice(0, 80),
    iluminacao: String(src.iluminacao ?? "").trim().slice(0, 80),
    fundo: String(src.fundo ?? "").trim().slice(0, 80),
    temperatura_cor: String(src.temperatura_cor ?? "").trim().slice(0, 80),
    presenca: String(src.presenca ?? "").trim().slice(0, 80),
    edicao_filtros: String(src.edicao_filtros ?? "").trim().slice(0, 80),
    graficos_sobrepostos: String(src.graficos_sobrepostos ?? "").trim().slice(0, 80),
    confianca,
  };
  if (!out.resumo && !out.enquadramento && !out.iluminacao && !out.fundo) {
    out.resumo = "Fotos do produto em destaque, luz natural";
    out.confianca = "baixa";
  }
  return out;
}

/** Rótulos curtos para a UI (Close, Luz natural…). */
export function estiloFotoRotulos(estilo) {
  const e = normalizeEstiloFotoIdentidade(estilo);
  const labels = [];
  const push = (v) => {
    const s = String(v || "").trim();
    if (s && !labels.includes(s) && labels.length < 8) labels.push(s);
  };
  push(e.enquadramento);
  push(e.iluminacao);
  push(e.fundo);
  push(e.presenca);
  push(e.edicao_filtros);
  push(e.graficos_sobrepostos);
  push(e.angulo);
  push(e.temperatura_cor);
  if (!labels.length && e.resumo) {
    for (const part of e.resumo.split(/[,;/|]+/)) push(part);
  }
  return labels.slice(0, 6);
}

/**
 * Índices de posts + % por cor / campo (prova na UI).
 * @param {unknown} raw
 */
export function normalizeEvidenciasIdentidade(raw) {
  const src = raw && typeof raw === "object" ? raw : {};
  /** @type {Record<string, { posts: number[], pct: number }>} */
  const cores = {};
  const coresSrc = src.cores && typeof src.cores === "object" ? src.cores : {};
  for (const [hexRaw, info] of Object.entries(coresSrc)) {
    const hex = normalizeHexColor(hexRaw);
    if (!hex) continue;
    const posts = Array.isArray(info?.posts)
      ? info.posts.map((n) => Number(n)).filter((n) => Number.isFinite(n) && n >= 0)
      : Array.isArray(info)
        ? info.map((n) => Number(n)).filter((n) => Number.isFinite(n) && n >= 0)
        : [];
    const pct = Number(info?.pct ?? info?.percentual ?? (posts.length ? Math.round((posts.length / 12) * 100) : 0));
    cores[hex] = {
      posts: [...new Set(posts)].slice(0, 30),
      pct: Math.min(100, Math.max(0, Number.isFinite(pct) ? Math.round(pct) : 0)),
    };
  }

  function fieldEv(key) {
    const v = src[key];
    if (Array.isArray(v)) {
      return {
        posts: v.map((n) => Number(n)).filter((n) => Number.isFinite(n) && n >= 0).slice(0, 30),
        confianca: "media",
      };
    }
    if (v && typeof v === "object") {
      let confianca = String(v.confianca ?? "media").trim().toLowerCase();
      if (confianca === "média") confianca = "media";
      if (!["alta", "media", "baixa"].includes(confianca)) confianca = "media";
      return {
        posts: Array.isArray(v.posts)
          ? v.posts.map((n) => Number(n)).filter((n) => Number.isFinite(n) && n >= 0).slice(0, 30)
          : [],
        confianca,
      };
    }
    return { posts: [], confianca: "media" };
  }

  return {
    cores,
    tipografia: fieldEv("tipografia"),
    estilo_foto: fieldEv("estilo_foto"),
    logo: fieldEv("logo"),
    tom_voz: fieldEv("tom_voz"),
    publico: fieldEv("publico"),
    sobre_empresa: fieldEv("sobre_empresa"),
    evitar: fieldEv("evitar"),
    total_posts: Math.min(
      30,
      Math.max(
        0,
        Number(src.total_posts) > 0
          ? Number(src.total_posts)
          : Object.keys(cores).length
            ? 12
            : 0,
      ),
    ),
  };
}

/**
 * @param {unknown} raw
 */
export function normalizeKitVisualIdentidade(raw) {
  if (raw == null || (typeof raw === "object" && !Object.keys(raw).length)) {
    return {
      fundo: "",
      estilo_foto: null,
      tipografia: null,
      posicao_logo: "",
      hierarquia_texto: "",
      formato_preco: "",
    };
  }
  const src = typeof raw === "object" ? raw : {};
  const hasTipografia =
    src.tipografia != null &&
    (typeof src.tipografia === "string" ? String(src.tipografia).trim() : true);
  const estiloRaw = src.estilo_foto ?? src.estilo_da_foto;
  const hasEstilo =
    estiloRaw != null && (typeof estiloRaw === "string" ? String(estiloRaw).trim() : true);
  const tipografia = hasTipografia ? normalizeTipografiaIdentidade(src.tipografia) : null;
  const estilo_foto = hasEstilo ? normalizeEstiloFotoIdentidade(estiloRaw) : null;
  return {
    fundo: String(src.fundo ?? estilo_foto?.fundo ?? "").trim().slice(0, 200),
    estilo_foto,
    tipografia,
    posicao_logo: String(src.posicao_logo ?? "").trim().slice(0, 120),
    hierarquia_texto: String(src.hierarquia_texto ?? "").trim().slice(0, 240),
    formato_preco: String(src.formato_preco ?? "").trim().slice(0, 120),
  };
}

function kitVisualTemConteudo(kit) {
  if (!kit || typeof kit !== "object") return false;
  if (kit.tipografia && (kit.tipografia.escolhida || kit.tipografia.descricao)) return true;
  if (kit.estilo_foto && (kit.estilo_foto.resumo || kit.estilo_foto.enquadramento)) return true;
  return ["fundo", "posicao_logo", "hierarquia_texto", "formato_preco"].some((k) =>
    String(kit[k] ?? "").trim(),
  );
}

/**
 * @param {Record<string, unknown>} raw
 */
export function normalizeIdentidadeDados(raw) {
  const src = raw && typeof raw === "object" ? raw : {};
  const tom = src.tom_voz;
  let tom_voz = "";
  if (Array.isArray(tom)) {
    tom_voz = tom.map((x) => String(x).trim()).filter(Boolean).join(", ");
  } else {
    tom_voz = String(tom ?? "").trim();
  }
  const kit_visual = normalizeKitVisualIdentidade(src.kit_visual);
  const evidencias = normalizeEvidenciasIdentidade(src.evidencias);
  const frase =
    String(src.exemplo_frase_marca ?? src.frase_marca ?? src.exemplo_frase ?? "")
      .trim()
      .slice(0, 120);
  return {
    tipo: IDENTIDADE_TIPO,
    sobre_empresa: String(src.sobre_empresa ?? "").trim().slice(0, 2000),
    segmento: String(src.segmento ?? src.segmento_inferido ?? "").trim().slice(0, 200),
    tom_voz: tom_voz.slice(0, 500),
    estilo_visual: sanitizeEstiloVisualText(String(src.estilo_visual ?? "")).slice(0, 800),
    assinatura_visual: normalizeIdentityText(src.assinatura_visual, 900),
    variacoes_campanha: normalizeIdentityText(src.variacoes_campanha, 900),
    regras_repeticao: normalizeIdentityText(src.regras_repeticao, 900),
    estrategia_cor_campanha: normalizeIdentityText(src.estrategia_cor_campanha, 600),
    evitar: String(src.evitar ?? "").trim().slice(0, 800),
    publico: String(src.publico ?? "").trim().slice(0, 500),
    cor_primaria: normalizeHexColor(src.cor_primaria) || "",
    cor_secundaria: normalizeHexColor(src.cor_secundaria) || "",
    cores_adicionais: normalizeCoresAdicionais(src.cores_adicionais),
    exemplo_frase_marca: frase,
    frase_marca: frase,
    site_url: String(src.site_url ?? "").trim().slice(0, 500),
    id_midia_referencia_analise: String(src.id_midia_referencia_analise ?? "").trim() || null,
    id_midia_logo: String(src.id_midia_logo ?? "").trim() || null,
    legenda_referencia: String(src.legenda_referencia ?? "").trim().slice(0, 2000),
    /** Texto livre — “papel em branco” que o agente lê quase cru. */
    papel_agente: normalizePapelAgente(src.papel_agente ?? src.texto_livre ?? ""),
    layouts: normalizeLayoutsIdentidade(src.layouts),
    kit_visual: kitVisualTemConteudo(kit_visual) ? kit_visual : null,
    evidencias,
  };
}

/**
 * Refina sugestão da análise (texto + coerência com paleta).
 * @param {Record<string, unknown>} raw
 * @param {{ primary?: string | null, secondary?: string | null, accents?: string[] } | null} palette
 * @param {{ nome_fantasia?: string, segmento?: string } | null} [empresaRow]
 */
export function refineIdentidadeFromAnalysis(raw, palette, empresaRow = null) {
  const cleaned = sanitizeIdentidadeLlmOutput(raw && typeof raw === "object" ? raw : {});
  const base = normalizeIdentidadeDados(cleaned);

  const fromPixels = [
    palette?.primary,
    palette?.secondary,
    ...(Array.isArray(palette?.accents) ? palette.accents : []),
  ].filter(Boolean);
  const fromVision = extractCoresMarcaFromLlm(cleaned);
  const fromLlm = [base.cor_primaria, base.cor_secundaria, ...base.cores_adicionais].filter(Boolean);
  const ranked = mergeBrandPaletteSources(
    { vision: fromVision, pixels: fromPixels, legacy: fromLlm },
    2 + CORES_ADICIONAIS_MAX,
  );
  base.cor_primaria = ranked.cor_primaria;
  base.cor_secundaria = ranked.cor_secundaria;
  base.cores_adicionais = ranked.cores_adicionais;

  if (base.tom_voz) {
    base.tom_voz = base.tom_voz
      .split(/[,;|/]+/)
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, 8)
      .join(", ");
  }

  const nome = String(empresaRow?.nome_fantasia ?? "").trim();
  if (!base.sobre_empresa && nome) {
    base.sobre_empresa = `${nome} — negócio local.`.slice(0, 2000);
  }
  if (!base.segmento && empresaRow?.segmento) {
    base.segmento = String(empresaRow.segmento).trim().slice(0, 200);
  }

  if (!base.evitar) {
    base.evitar = EVITAR_PADRAO_IMAGEM;
  }

  if (base.estilo_visual) {
    base.estilo_visual = sanitizeEstiloVisualText(base.estilo_visual).slice(0, 800);
  } else if (!allBrandColorsFromIdentidade(base).length) {
    base.estilo_visual = "Limpo e moderno, fundo claro, tipografia legível";
  } else {
    base.estilo_visual = "Visual alinhado à paleta da marca, limpo e profissional";
  }

  // Tipografia / estilo_foto nunca vazios após análise.
  const kitSrc =
    (base.kit_visual && typeof base.kit_visual === "object" ? base.kit_visual : null) ||
    (cleaned.kit_visual && typeof cleaned.kit_visual === "object" ? cleaned.kit_visual : null) ||
    {};
  const kit = normalizeKitVisualIdentidade({
    fundo: kitSrc.fundo || "Fundo claro",
    posicao_logo: kitSrc.posicao_logo || "Canto inferior direito",
    hierarquia_texto: kitSrc.hierarquia_texto || "",
    formato_preco: kitSrc.formato_preco || "R$ 00,00",
    tipografia: kitSrc.tipografia ?? "",
    estilo_foto: kitSrc.estilo_foto ?? kitSrc.estilo_da_foto ?? "",
  });
  if (!kit.posicao_logo) kit.posicao_logo = "Canto inferior direito";
  if (!kit.formato_preco) kit.formato_preco = "R$ 00,00";
  if (!kit.fundo) kit.fundo = kit.estilo_foto?.fundo || "Fundo claro";
  if (!kit.tipografia) kit.tipografia = normalizeTipografiaIdentidade("");
  if (!kit.estilo_foto) kit.estilo_foto = normalizeEstiloFotoIdentidade("");
  base.kit_visual = kit;

  if (cleaned.evidencias) {
    base.evidencias = normalizeEvidenciasIdentidade(cleaned.evidencias);
  }

  return base;
}

/**
 * Une paletas de várias análises (fotos) priorizando verde/azul/neutros sobre marrom de mascote.
 * @param {Record<string, unknown>} current
 * @param {Record<string, unknown>} incoming
 */
export function mergeIdentidadePaletteFields(current, incoming) {
  const cur = normalizeIdentidadeDados(current || {});
  const inc = normalizeIdentidadeDados(incoming || {});
  const hexes = [
    cur.cor_primaria,
    cur.cor_secundaria,
    ...cur.cores_adicionais,
    inc.cor_primaria,
    inc.cor_secundaria,
    ...inc.cores_adicionais,
  ];
  return assignRankedPalette(hexes, 2 + CORES_ADICIONAIS_MAX);
}

/**
 * @param {Record<string, unknown>} dados
 */
export function identidadeCompletude(dados) {
  const d = normalizeIdentidadeDados(dados);
  const temPapel = String(d.papel_agente || "").trim().length >= 40;
  const temJeito = Boolean(d.estilo_visual) || Boolean(d.assinatura_visual) || temPapel;
  const checks = [
    { key: "id_midia_logo", ok: Boolean(d.id_midia_logo) },
    { key: "cor_primaria", ok: Boolean(d.cor_primaria) },
    { key: "estilo_visual", ok: temJeito },
    { key: "papel_agente", ok: temPapel },
    { key: "evitar", ok: Boolean(d.evitar) },
  ];
  const done = checks.filter((c) => c.ok).length;
  return {
    percentual: Math.round((done / checks.length) * 100),
    pronto_para_imagem: Boolean(d.id_midia_logo && d.cor_primaria && temJeito),
    faltando: checks.filter((c) => !c.ok).map((c) => c.key),
  };
}

/**
 * Extrai dados de identidade de uma linha contexto_empresa.
 * @param {Record<string, unknown> | null | undefined} row
 */
export function identidadeFromContextoRow(row) {
  if (!row || !isIdentidadeMarcaContexto(row)) return null;
  const dados = row.dados_json;
  const base = dados && typeof dados === "object" ? dados : {};
  return {
    id_contexto_empresa: row.id_contexto_empresa ?? null,
    nome: String(row.nome ?? IDENTIDADE_CONTEXTO_NOME),
    descricao: String(row.descricao ?? ""),
    dados: normalizeIdentidadeDados(base),
    completude: identidadeCompletude(base),
  };
}

/**
 * Bloco em inglês para FLUX (prioridade alta).
 * @param {Record<string, unknown> | null} dados
 * @param {number} maxLen
 */
export function formatBrandIdentityBlockForFlux(dados, maxLen = 420) {
  const d = normalizeIdentidadeDados(dados || {});
  const parts = [];
  const cores = allBrandColorsFromIdentidade(d);
  if (cores.length) {
    parts.push(`Brand color palette (background, accents, typography): ${cores.join(", ")}.`);
  }
  if (d.estilo_visual) parts.push(`Visual style: ${d.estilo_visual}.`);
  if (d.assinatura_visual) parts.push(`Visual signature: ${compactPromptText(d.assinatura_visual, 150)}.`);
  if (d.regras_repeticao) parts.push(`Recurring layout rules: ${compactPromptText(d.regras_repeticao, 130)}.`);
  if (d.tom_voz) parts.push(`Tone/mood: ${d.tom_voz}.`);
  if (d.publico) parts.push(`Audience: ${d.publico}.`);
  if (d.evitar) parts.push(`Avoid: ${d.evitar}.`);
  if (d.sobre_empresa) parts.push(`Brand: ${d.sobre_empresa.slice(0, 280)}.`);
  parts.push("Do NOT copy any old post layout or duplicate reference poster design.");
  let s = parts.join(" ");
  if (s.length > maxLen) s = `${s.slice(0, maxLen - 1)}…`;
  return s.trim();
}

/**
 * Identidade resumida para modelos de imagem (poucas palavras + hex).
 * @param {Record<string, unknown> | null} dados
 * @param {number} maxLen
 */
export function formatBrandIdentityCompact(dados, maxLen = 140) {
  const d = normalizeIdentidadeDados(dados || {});
  const cores = allBrandColorsFromIdentidade(d).slice(0, 5);
  const signature = compactPromptText(d.assinatura_visual, 64);
  const styleRaw = String(d.estilo_visual ?? "")
    .split(/[,;]/)
    .map((x) => x.trim())
    .filter(Boolean)
    .slice(0, 2)
    .join(", ");
  const parts = [];
  if (cores.length) parts.push(`colors ${cores.join(" ")}`);
  if (styleRaw) parts.push(styleRaw.slice(0, 72));
  if (signature) parts.push(signature);
  let s = parts.join(", ");
  if (s.length > maxLen) s = `${s.slice(0, maxLen - 1)}…`;
  return s.trim();
}

/**
 * Bloco em português para GPT Image 2 (pipeline raw): leis da marca (inquestionáveis).
 * @param {Record<string, unknown> | null} dados
 * @param {number} maxLen
 */
export function formatBrandIdentityForRawPrompt(dados, maxLen = 900) {
  const d = normalizeIdentidadeDados(dados || {});
  const lines = [
    "LEIS DA MARCA (inquestionáveis — se o pedido conflitar, a marca vence):",
  ];
  const cores = allBrandColorsFromIdentidade(d);
  if (cores.length) {
    lines.push(`OBRIGATÓRIO — paleta: ${cores.join(", ")}. Proibido cores fora desta paleta.`);
  }
  if (d.estilo_visual) {
    lines.push(`OBRIGATÓRIO — estilo visual: ${d.estilo_visual}.`);
  }
  if (d.assinatura_visual) {
    lines.push(`OBRIGATÓRIO — assinatura visual: ${compactPromptText(d.assinatura_visual, 220)}.`);
  }
  const papel = String(d.papel_agente || "").trim();
  if (papel) {
    const clip = papel.length > 500 ? `${papel.slice(0, 499)}…` : papel;
    lines.push(`Notas da marca (papel livre):\n${clip}`);
  }
  if (d.variacoes_campanha) {
    lines.push(`Variações permitidas: ${compactPromptText(d.variacoes_campanha, 180)}.`);
  }
  if (d.regras_repeticao) {
    lines.push(`Regras de layout: ${compactPromptText(d.regras_repeticao, 180)}.`);
  }
  if (d.estrategia_cor_campanha) {
    lines.push(`Estratégia de cor: ${compactPromptText(d.estrategia_cor_campanha, 190)}.`);
  }
  const evitar = String(d.evitar || "").trim() || EVITAR_PADRAO_IMAGEM;
  lines.push(`VETO ABSOLUTO — evitar: ${evitar}.`);
  if (d.tom_voz) lines.push(`Mood/atmosfera: ${d.tom_voz}.`);
  if (d.publico) lines.push(`Público-alvo (estética): ${d.publico}.`);
  if (d.id_midia_logo) {
    lines.push(
      "OBRIGATÓRIO — logo oficial do acervo como marca d'água discreta (~7–9% da altura, canto livre). NUNCA inventar logotipo.",
    );
  } else {
    lines.push("Sem logo cadastrado — NÃO inventar logotipo.");
  }
  lines.push(
    "PRODUTO: se houver PNG do acervo, preservar embalagem/rótulo com fidelidade — NÃO redesenhar.",
  );
  if (d.segmento) lines.push(`Segmento: ${d.segmento}.`);
  if (d.sobre_empresa) lines.push(`Contexto: ${String(d.sobre_empresa).slice(0, 200)}.`);
  if (d.exemplo_frase_marca) {
    lines.push(
      `Estilo de headline (criar texto novo neste tom, não copiar literal): «${String(d.exemplo_frase_marca).slice(0, 80)}».`,
    );
  }
  if (lines.length <= 1) return "";
  let s = lines.join("\n");
  if (s.length > maxLen) s = `${s.slice(0, maxLen - 1)}…`;
  return s.trim();
}

/**
 * Nome aproximado, em inglês, de uma cor #RRGGBB (o gerador segue melhor «blue» que só o código).
 * @param {string} hex
 */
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
  if (l < 0.1) return "black";
  if (l > 0.93) return "white";
  if (s < 0.12) return l < 0.35 ? "dark gray" : l > 0.7 ? "light gray" : "gray";
  // Tons claros de amarelo/laranja são creme/bege, não «laranja claro».
  if (h >= 20 && h < 60 && l > 0.8) return "cream";
  let base;
  if (h < 15 || h >= 345) base = "red";
  else if (h < 40) base = l < 0.4 ? "brown" : "orange";
  else if (h < 65) base = "yellow";
  else if (h < 90) base = "lime green";
  else if (h < 165) base = "green";
  else if (h < 195) base = "teal";
  else if (h < 255) base = "blue";
  else if (h < 290) base = "purple";
  else base = "pink";
  if (base === "brown") return l < 0.2 ? "dark brown" : "brown";
  return l < 0.25 ? `dark ${base}` : l > 0.75 ? `light ${base}` : base;
}

/**
 * Identidade da marca para a imagem de PRODUTO do acervo: as cores e o estilo valem para fundo,
 * tipografia, elementos gráficos e luz — nunca para a embalagem, que a referência já define.
 * (O formatador do prompt «raw» proíbe cores fora da paleta, o que brigaria com rótulos coloridos.)
 *
 * @param {Record<string, unknown> | null} dados
 * @param {number} [maxLen]
 * @param {{ coresDoCliente?: string[] | null }} [opts] cores que o cliente escolheu para ESTE post:
 *   valem no lugar da paleta padrão da marca, só nesse post.
 */
export function formatBrandIdentityForProductPrompt(dados, maxLen = 1100, opts = {}) {
  const d = normalizeIdentidadeDados(dados || {});
  const coresDoCliente = (Array.isArray(opts?.coresDoCliente) ? opts.coresDoCliente : []).filter((c) =>
    /^#[0-9a-f]{6}$/i.test(String(c)),
  );
  const cores = coresDoCliente.length ? coresDoCliente : allBrandColorsFromIdentidade(d);
  const evitar = String(d.evitar || "").trim() || EVITAR_PADRAO_IMAGEM;
  const partes = [
    "Brand identity: it governs the background, typography, graphic elements, lighting and mood. " +
      "It NEVER changes the product packaging, which must stay exactly as in the reference pictures. " +
      (coresDoCliente.length
        ? "If the client's request conflicts with the brand identity, the brand identity wins, " +
          "except for the color palette that the client chose for this post."
        : "If the client's request conflicts with the brand identity, the brand identity wins."),
  ];
  if (cores.length) {
    const paleta = cores
      .map((c) => {
        const nome = nomeAproximadoDaCor(c);
        return nome ? `${nome} (${c})` : c;
      })
      .join(", ");
    partes.push(
      coresDoCliente.length
        ? `Color palette for THIS post (chosen by the client; it replaces the brand's default palette): ${paleta}. The background, headline text and graphic elements must be built mainly from these colors.`
        : `Brand color palette: ${paleta}. The background, headline text and graphic elements must be built mainly from these colors.`,
    );
  }
  const semPontoFinal = (t, n) => compactPromptText(t, n).replace(/[.\s]+$/, "");
  if (d.estilo_visual) partes.push(`Visual style: ${semPontoFinal(d.estilo_visual, 260)}.`);
  if (d.assinatura_visual) partes.push(`Visual signature: ${semPontoFinal(d.assinatura_visual, 180)}.`);
  if (d.tom_voz) partes.push(`Mood: ${semPontoFinal(d.tom_voz, 120)}.`);
  const papel = String(d.papel_agente || "").trim();
  if (papel) partes.push(`Brand notes: ${compactPromptText(papel, 300)}`);
  partes.push(`Avoid: ${semPontoFinal(evitar, 300)}.`);
  let s = partes.join(" ");
  if (s.length > maxLen) s = `${s.slice(0, maxLen - 1)}…`;
  return s.trim();
}

/** Há dados de identidade úteis para geração de imagem. */
export function hasIdentidadeParaImagem(dados) {
  const d = normalizeIdentidadeDados(dados || {});
  return Boolean(
    allBrandColorsFromIdentidade(d).length ||
      String(d.estilo_visual ?? "").trim() ||
      String(d.assinatura_visual ?? "").trim() ||
      String(d.variacoes_campanha ?? "").trim() ||
      String(d.regras_repeticao ?? "").trim() ||
      String(d.estrategia_cor_campanha ?? "").trim() ||
      String(d.tom_voz ?? "").trim() ||
      String(d.sobre_empresa ?? "").trim() ||
      String(d.id_midia_logo ?? "").trim(),
  );
}

/**
 * @param {Array<Record<string, unknown>>} contextoRows
 */
export function partitionContextosIdentidade(contextoRows) {
  const identidadeRow = (contextoRows || []).find((r) => isIdentidadeMarcaContexto(r)) || null;
  const campanhaRows = (contextoRows || []).filter((r) => !isIdentidadeMarcaContexto(r));
  const identidadeDados = identidadeRow
    ? normalizeIdentidadeDados(
        identidadeRow.dados_json && typeof identidadeRow.dados_json === "object"
          ? identidadeRow.dados_json
          : {},
      )
    : null;
  return { identidadeRow, identidadeDados, campanhaRows };
}

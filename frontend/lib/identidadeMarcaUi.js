import { authApiFetchWithToken } from "./auth";
import { assignRankedPalette, normalizeHexColor as normalizeHexBrand } from "./brandColorScore.js";
import { toUserMessage } from "./userMessages.js";
export {
  PALETA_CORES_MAX,
  isValidHexRrggbb,
  paletteFromDados,
  dadosFromPalette,
  addCorNaPaleta,
  removeCorDaPaleta,
  setCorNaPaleta,
  setCorPrincipalNaPaleta,
  moveCorNaPaleta,
  nomeAproximadoDaCor,
  chipsFromCommaText,
  commaTextFromChips,
  mergeIdentidadeAposReanalise,
} from "./identidadeMarcaPalette.js";
import { normalizeCoresAdicionaisList as normalizeCoresAdicionaisListPalette } from "./identidadeMarcaPalette.js";

function throwUserError(err, contexto) {
  console.error("identidadeMarcaUi:", err);
  throw new Error(toUserMessage(err, contexto));
}

export const MAX_FOTOS_IDENTIDADE = 12;

/** Tamanho recomendado para logo nas artes (mínimo 512 px desativado temporariamente). */
export const LOGO_IDENTIDADE_IDEAL_LADO_MAIOR_PX = 1024;

/** Nome fixo do contexto de identidade (um por empresa). */
export const IDENTIDADE_CONTEXTO_NOME = "Identidade da marca";
export const IDENTIDADE_TIPO = "identidade_marca";

/**
 * Linha bruta da API (`contexto_empresa`) ou item normalizado com `.row`.
 * @param {Record<string, unknown> | null | undefined} row
 */
export function isIdentidadeMarcaContextoRow(row) {
  if (!row || typeof row !== "object") return false;
  const base = row.row && typeof row.row === "object" ? row.row : row;
  const schema = base.schema_json;
  const dados = base.dados_json;
  if (schema && typeof schema === "object" && schema.tipo === IDENTIDADE_TIPO) return true;
  if (dados && typeof dados === "object" && dados.tipo === IDENTIDADE_TIPO) return true;
  const nome = String(base.nome ?? "")
    .trim()
    .toLowerCase();
  return nome === IDENTIDADE_CONTEXTO_NOME.toLowerCase();
}

/** Análise de fotos (vision); abaixo do proxy do Next (~320s) e do backend (240s). */
export const IDENTIDADE_ANALISE_TIMEOUT_MS = 270_000;

/** Cores de placeholder antigas do formulário — não tratar como escolha do usuário. */
export const CORES_PLACEHOLDER_FORM = ["#6B2D9E", "#D4AF37"];

export const emptyDados = {
  sobre_empresa: "",
  segmento: "",
  tom_voz: "",
  estilo_visual: "",
  assinatura_visual: "",
  variacoes_campanha: "",
  regras_repeticao: "",
  estrategia_cor_campanha: "",
  evitar: "",
  publico: "",
  cor_primaria: "",
  cor_secundaria: "",
  cores_adicionais: [],
  exemplo_frase_marca: "",
  frase_marca: "",
  site_url: "",
  id_midia_referencia_analise: null,
  id_midia_logo: null,
  legenda_referencia: "",
  papel_agente: "",
  layouts: [],
  kit_visual: null,
  evidencias: null,
};

const HEX_RE = /^#([0-9A-Fa-f]{6}|[0-9A-Fa-f]{3})$/;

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

/** Checklist leve — o que a arte precisa. */
export const PILARES_COMPLETUDE = [
  { key: "id_midia_logo", label: "Logo", obrigatorio: true },
  { key: "cor_primaria", label: "Cores", obrigatorio: true },
  { key: "estilo_visual", label: "Estilo", obrigatorio: true },
  { key: "papel_agente", label: "Papel", obrigatorio: false },
  { key: "evitar", label: "Evitar", obrigatorio: false },
];

const MERGE_KEYS = [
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
  "cor_primaria",
  "cor_secundaria",
  "cores_adicionais",
  "exemplo_frase_marca",
];

export const CORES_ADICIONAIS_MAX = 4;

/** @param {unknown} raw */
export function normalizeCoresAdicionaisList(raw) {
  return normalizeCoresAdicionaisListPalette(raw);
}

/** Snapshot estável para dirty-check. @param {Record<string, unknown>} dados */
export function identitySnapshot(dados) {
  const d = dadosFromApi(dados);
  return JSON.stringify({
    sobre_empresa: d.sobre_empresa,
    segmento: d.segmento,
    tom_voz: d.tom_voz,
    estilo_visual: d.estilo_visual,
    assinatura_visual: d.assinatura_visual,
    variacoes_campanha: d.variacoes_campanha,
    regras_repeticao: d.regras_repeticao,
    estrategia_cor_campanha: d.estrategia_cor_campanha,
    evitar: d.evitar,
    publico: d.publico,
    cor_primaria: d.cor_primaria,
    cor_secundaria: d.cor_secundaria,
    cores_adicionais: d.cores_adicionais,
    exemplo_frase_marca: d.exemplo_frase_marca,
    frase_marca: d.frase_marca,
    id_midia_logo: d.id_midia_logo,
    papel_agente: d.papel_agente,
    kit_visual: d.kit_visual,
    layouts: d.layouts,
    evidencias: d.evidencias,
  });
}

/** Normaliza tipografia (string legada ou objeto). */
export function tipografiaFromKit(raw) {
  if (typeof raw === "string") {
    const descricao = raw.trim();
    return {
      descricao: descricao || "Sans-serif moderna",
      categoria: "sans-serif",
      peso: "bold",
      caixa: "normal",
      sugestoes: [
        { google_font: "Inter", motivo: "moderna" },
        { google_font: "Montserrat", motivo: "próxima" },
        { google_font: "Poppins", motivo: "amigável" },
      ],
      escolhida: "Inter",
      confianca: "baixa",
    };
  }
  const src = raw && typeof raw === "object" ? raw : {};
  const sugestoes = Array.isArray(src.sugestoes)
    ? src.sugestoes
        .map((s) =>
          typeof s === "string"
            ? { google_font: s, motivo: "" }
            : {
                google_font: String(s?.google_font || "").trim(),
                motivo: String(s?.motivo || "").trim(),
              },
        )
        .filter((s) => s.google_font)
        .slice(0, 3)
    : [
        { google_font: "Inter", motivo: "moderna" },
        { google_font: "Montserrat", motivo: "próxima" },
        { google_font: "Poppins", motivo: "amigável" },
      ];
  const escolhida =
    String(src.escolhida || "").trim() || sugestoes[0]?.google_font || "Inter";
  let confianca = String(src.confianca || "media").toLowerCase();
  if (confianca === "média") confianca = "media";
  if (!["alta", "media", "baixa"].includes(confianca)) confianca = "media";
  return {
    descricao: String(src.descricao || "").trim() || `${escolhida}, sans-serif`,
    categoria: String(src.categoria || "sans-serif").trim() || "sans-serif",
    peso: String(src.peso || "bold").trim() || "bold",
    caixa: String(src.caixa || "normal").trim() || "normal",
    sugestoes,
    escolhida,
    confianca,
  };
}

/** Estilo das fotos (string ou objeto). */
export function estiloFotoFromKit(raw) {
  if (typeof raw === "string") {
    const resumo = raw.trim() || "Fotos do produto em destaque, luz natural";
    return {
      resumo,
      enquadramento: "",
      angulo: "",
      iluminacao: "",
      fundo: "",
      temperatura_cor: "",
      presenca: "",
      edicao_filtros: "",
      graficos_sobrepostos: "",
      confianca: "baixa",
    };
  }
  const src = raw && typeof raw === "object" ? raw : {};
  let confianca = String(src.confianca || "media").toLowerCase();
  if (confianca === "média") confianca = "media";
  if (!["alta", "media", "baixa"].includes(confianca)) confianca = "media";
  return {
    resumo: String(src.resumo || "").trim() || "Fotos do produto em destaque, luz natural",
    enquadramento: String(src.enquadramento || "").trim(),
    angulo: String(src.angulo || "").trim(),
    iluminacao: String(src.iluminacao || "").trim(),
    fundo: String(src.fundo || "").trim(),
    temperatura_cor: String(src.temperatura_cor || "").trim(),
    presenca: String(src.presenca || "").trim(),
    edicao_filtros: String(src.edicao_filtros || "").trim(),
    graficos_sobrepostos: String(src.graficos_sobrepostos || "").trim(),
    confianca,
  };
}

/** Rótulos curtos para cartão de estilo das fotos. */
export function estiloFotoRotulosUi(estilo) {
  const e = estiloFotoFromKit(estilo);
  const labels = [];
  const push = (v) => {
    const s = String(v || "").trim();
    if (s && !labels.includes(s) && labels.length < 6) labels.push(s);
  };
  push(e.enquadramento);
  push(e.iluminacao);
  push(e.fundo);
  push(e.presenca);
  push(e.edicao_filtros);
  push(e.graficos_sobrepostos);
  if (!labels.length && e.resumo) {
    for (const part of e.resumo.split(/[,;/|]+/)) push(part);
  }
  if (!labels.length) {
    return ["Close", "Luz natural", "Fundo claro", "Sem pessoas", "Cores fiéis", "Logo no canto"];
  }
  return labels;
}

/**
 * @param {Record<string, unknown> | null | undefined} evidencias
 * @param {string} field
 */
export function provaDoCampo(evidencias, field) {
  const ev = evidencias && typeof evidencias === "object" ? evidencias : {};
  const total = Number(ev.total_posts) || 0;
  if (field === "cores" || field.startsWith("#")) {
    return { posts: [], confianca: "alta", total };
  }
  const info = ev[field];
  if (!info || typeof info !== "object") {
    return { posts: [], confianca: "media", total };
  }
  let confianca = String(info.confianca || "media").toLowerCase();
  if (confianca === "média") confianca = "media";
  return {
    posts: Array.isArray(info.posts) ? info.posts : [],
    confianca: ["alta", "media", "baixa"].includes(confianca) ? confianca : "media",
    total,
  };
}

/**
 * @param {Record<string, unknown> | null | undefined} evidencias
 * @param {string} hex
 */
export function provaDaCor(evidencias, hex) {
  const ev = evidencias && typeof evidencias === "object" ? evidencias : {};
  const cores = ev.cores && typeof ev.cores === "object" ? ev.cores : {};
  const key = normalizeHexColor(hex) || String(hex || "").toUpperCase();
  const info = cores[key] || cores[String(hex || "").toUpperCase()] || null;
  const total = Number(ev.total_posts) || 12;
  if (!info) return { posts: [], count: 0, pct: 0, total };
  const posts = Array.isArray(info.posts) ? info.posts : [];
  return {
    posts,
    count: posts.length || Number(info.count) || 0,
    pct: Number(info.pct) || 0,
    total,
  };
}

export function dadosFromApi(raw) {
  if (!raw || typeof raw !== "object") return { ...emptyDados };
  const layouts = Array.isArray(raw.layouts)
    ? raw.layouts
        .map((item) => ({
          nome: String(item?.nome || "").trim(),
          descricao: String(item?.descricao || "").trim(),
          espacos_texto: Array.isArray(item?.espacos_texto)
            ? item.espacos_texto.map((x) => String(x || "").trim()).filter(Boolean)
            : [],
        }))
        .filter((l) => l.nome || l.descricao)
        .slice(0, 4)
    : [];
  let kit = null;
  if (raw.kit_visual && typeof raw.kit_visual === "object") {
    kit = {
      fundo: String(raw.kit_visual.fundo || "").trim(),
      estilo_foto: estiloFotoFromKit(raw.kit_visual.estilo_foto),
      tipografia: tipografiaFromKit(raw.kit_visual.tipografia),
      posicao_logo: String(raw.kit_visual.posicao_logo || "").trim(),
      hierarquia_texto: String(raw.kit_visual.hierarquia_texto || "").trim(),
      formato_preco: String(raw.kit_visual.formato_preco || "").trim(),
    };
  }
  const frase =
    String(raw.exemplo_frase_marca || raw.frase_marca || "").trim() || "";
  const evidencias =
    raw.evidencias && typeof raw.evidencias === "object" ? raw.evidencias : null;
  const kitOk =
    kit &&
    (kit.fundo ||
      kit.posicao_logo ||
      kit.hierarquia_texto ||
      kit.formato_preco ||
      kit.tipografia?.escolhida ||
      kit.estilo_foto?.resumo);
  return {
    sobre_empresa: raw.sobre_empresa || "",
    segmento: raw.segmento || "",
    tom_voz: raw.tom_voz || "",
    estilo_visual: raw.estilo_visual || "",
    assinatura_visual: raw.assinatura_visual || "",
    variacoes_campanha: raw.variacoes_campanha || "",
    regras_repeticao: raw.regras_repeticao || "",
    estrategia_cor_campanha: raw.estrategia_cor_campanha || "",
    evitar: raw.evitar || "",
    publico: raw.publico || "",
    cor_primaria: normalizeHexColor(raw.cor_primaria) || "",
    cor_secundaria: normalizeHexColor(raw.cor_secundaria) || "",
    cores_adicionais: normalizeCoresAdicionaisList(raw.cores_adicionais),
    exemplo_frase_marca: frase,
    frase_marca: frase,
    site_url: raw.site_url || "",
    id_midia_referencia_analise: raw.id_midia_referencia_analise || null,
    id_midia_logo: raw.id_midia_logo || null,
    legenda_referencia: raw.legenda_referencia || "",
    papel_agente: String(raw.papel_agente || raw.texto_livre || "").trim(),
    layouts,
    kit_visual: kitOk ? kit : null,
    evidencias,
  };
}

/**
 * @param {Record<string, string>} dados
 */
/** Há conteúdo de identidade já salvo ou analisado (não só cores padrão vazias). */
export function temConteudoIdentidade(dados) {
  if (!dados || typeof dados !== "object") return false;
  return Boolean(
    String(dados.papel_agente ?? "").trim() ||
      String(dados.sobre_empresa ?? "").trim() ||
      String(dados.tom_voz ?? "").trim() ||
      String(dados.estilo_visual ?? "").trim() ||
      String(dados.assinatura_visual ?? "").trim() ||
      String(dados.variacoes_campanha ?? "").trim() ||
      String(dados.regras_repeticao ?? "").trim() ||
      String(dados.estrategia_cor_campanha ?? "").trim() ||
      String(dados.segmento ?? "").trim() ||
      String(dados.publico ?? "").trim() ||
      String(dados.evitar ?? "").trim() ||
      String(dados.exemplo_frase_marca ?? "").trim() ||
      String(dados.id_midia_logo ?? "").trim(),
  );
}

export function calcCompletudeLocal(dados) {
  const d = dados || {};
  const temPapel = String(d.papel_agente ?? "").trim().length >= 40;
  const temJeito =
    Boolean(String(d.estilo_visual ?? "").trim()) ||
    Boolean(String(d.assinatura_visual ?? "").trim()) ||
    temPapel;
  const checks = PILARES_COMPLETUDE.map(({ key }) => {
    if (key === "estilo_visual") return { key, ok: temJeito };
    if (key === "papel_agente") return { key, ok: temPapel };
    return { key, ok: Boolean(String(d[key] ?? "").trim()) };
  });
  const done = checks.filter((c) => c.ok).length;
  return {
    percentual: Math.round((done / checks.length) * 100),
    pronto_para_imagem:
      Boolean(String(d.id_midia_logo ?? "").trim()) &&
      Boolean(String(d.cor_primaria ?? "").trim()) &&
      temJeito,
    faltando: checks.filter((c) => !c.ok).map((c) => c.key),
  };
}

/**
 * Preenche só campos vazios; respeita campos editados manualmente.
 * @param {Record<string, string>} current
 * @param {Record<string, unknown>} sugestao
 * @param {Set<string>} [lockedFields]
 */
export function mergeIdentidadeSugestao(current, sugestao, lockedFields = new Set()) {
  const out = { ...current };
  if (!sugestao || typeof sugestao !== "object") return out;

  for (const key of MERGE_KEYS) {
    if (lockedFields.has(key)) continue;
    const next = sugestao[key];
    if (next == null || String(next).trim() === "") continue;

    if (key === "cor_primaria" || key === "cor_secundaria" || key === "cores_adicionais") {
      continue;
    }

    const cur = String(out[key] ?? "").trim();
    if (!cur) out[key] = String(next).trim();
  }

  if (
    !lockedFields.has("cor_primaria") &&
    !lockedFields.has("cor_secundaria") &&
    !lockedFields.has("cores_adicionais")
  ) {
    const palette = assignRankedPalette([
      out.cor_primaria,
      out.cor_secundaria,
      ...(Array.isArray(out.cores_adicionais) ? out.cores_adicionais : []),
      sugestao.cor_primaria,
      sugestao.cor_secundaria,
      ...(Array.isArray(sugestao.cores_adicionais) ? sugestao.cores_adicionais : []),
    ].map((c) => normalizeHexBrand(c) || normalizeHexColor(c)).filter(Boolean));
    out.cor_primaria = palette.cor_primaria;
    out.cor_secundaria = palette.cor_secundaria;
    out.cores_adicionais = normalizeCoresAdicionaisList(palette.cores_adicionais);
  }

  return out;
}

/** @param {string} value */
export function corEPlaceholderLegado(value) {
  const hex = normalizeHexColor(value);
  if (!hex) return true;
  return CORES_PLACEHOLDER_FORM.includes(hex);
}

export function toBase64WithoutPrefix(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const full = String(reader.result || "");
      const idx = full.indexOf(",");
      resolve(idx >= 0 ? full.slice(idx + 1) : full);
    };
    reader.onerror = () => reject(new Error("Falha ao ler arquivo."));
    reader.readAsDataURL(file);
  });
}

function getTipoMidia(file) {
  if (file.type.startsWith("image/")) return "imagem";
  return "outro";
}

/**
 * @param {string} empresaId
 * @param {File} file
 * @param {string | null} [idPasta]
 */
/**
 * Upload no acervo geral (painel Mídias).
 * @param {string} empresaId
 * @param {File} file
 * @param {string | null} [idPasta]
 */
export async function uploadImagemMidia(empresaId, file, idPasta = null) {
  return uploadImagemMidiaComOrigem(empresaId, file, {
    id_pasta: idPasta,
    origem_upload: "upload_manual",
  });
}

/**
 * @param {File} file
 * @returns {Promise<{ width: number, height: number }>}
 */
export function readImageFileDimensions(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve({
        width: img.naturalWidth || 0,
        height: img.naturalHeight || 0,
      });
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("Não foi possível ler a imagem."));
    };
    img.src = url;
  });
}

/**
 * @param {number} width
 * @param {number} height
 * @returns {string | null} mensagem de erro ou null se ok
 */
export function validateLogoIdentidadeArquivo(width, height) {
  const w = Math.max(0, Math.round(Number(width) || 0));
  const h = Math.max(0, Math.round(Number(height) || 0));
  if (w < 1 || h < 1) return "Não foi possível ler o tamanho da imagem.";
  return null;
}

/**
 * Remove fotos antigas gravadas só para análise (legado). Logo da identidade permanece.
 * @param {string} empresaId
 */
export async function limparFotosAnaliseIdentidade(empresaId) {
  await authApiFetchWithToken(`/empresas/${encodeURIComponent(empresaId)}/identidade/limpar-fotos-analise`, {
    method: "POST",
    body: JSON.stringify({}),
  });
}

/**
 * @param {string} empresaId
 */
export async function fetchIdentidadeAnaliseJob(empresaId) {
  const result = await authApiFetchWithToken(`/empresas/${encodeURIComponent(empresaId)}/identidade/analise-job`);
  if (!result.ok || result.networkError) {
    throwUserError(result.networkError || result.json?.error || "Falha ao consultar análise.", "identidade");
  }
  return result.json?.job || null;
}

/**
 * @param {string} empresaId
 * @param {{
 *   midia_ids?: string[],
 *   temp_ids?: string[],
 *   images?: Array<{
 *     image_base64: string,
 *     mime_type?: string,
 *     nome_arquivo?: string,
 *     legenda?: string,
 *   }>,
 *   inclui_site?: boolean,
 *   site_url?: string,
 *   legenda_post?: string,
 *   modo_lote?: boolean,
 *   dados_base?: Record<string, unknown>,
 * }} body
 */
export async function startIdentidadeAnaliseJob(empresaId, body) {
  const result = await authApiFetchWithToken(`/empresas/${encodeURIComponent(empresaId)}/identidade/analise-job`, {
    method: "POST",
    body: JSON.stringify(body),
  });
  if (!result.ok || result.networkError) {
    const msg = toUserMessage(
      result.networkError || result.json?.error || "Falha ao iniciar análise.",
      "identidade",
    );
    console.error("identidadeMarcaUi.startJob:", result.networkError || result.json);
    const err = new Error(msg);
    err.status = result.status;
    err.job = result.json?.job || null;
    throw err;
  }
  return result.json?.job || null;
}

/**
 * Cancela análise em andamento para o progresso sumir e o usuário reiniciar no painel.
 * @param {string} empresaId
 */
export async function cancelIdentidadeAnaliseJob(empresaId) {
  const result = await authApiFetchWithToken(
    `/empresas/${encodeURIComponent(empresaId)}/identidade/analise-job/cancel`,
    { method: "POST", body: "{}" },
  );
  if (!result.ok || result.networkError) {
    throwUserError(result.networkError || result.json?.error || "Falha ao cancelar a análise.", "identidade");
  }
  return result.json?.job || null;
}

/**
 * @param {string} empresaId
 * @param {string} perfil
 */
/** Import pode baixar + subir várias imagens; acima do timeout padrão (25s). */
export const INSTAGRAM_IMPORT_TIMEOUT_MS = 120_000;

export async function importarInstagramIdentidade(empresaId, perfil) {
  const result = await authApiFetchWithToken(
    `/empresas/${encodeURIComponent(empresaId)}/identidade/instagram/importar`,
    {
      method: "POST",
      body: JSON.stringify({ perfil }),
      timeoutMs: INSTAGRAM_IMPORT_TIMEOUT_MS,
      timeoutLabel: "identidade",
    },
  );
  if (!result.ok || result.networkError) {
    throwUserError(
      result.networkError || result.json?.error || "Falha ao importar posts do Instagram.",
      "instagram",
    );
  }
  return {
    username: String(result.json?.username || "").trim(),
    fonte: String(result.json?.fonte || "").trim(),
    posts: Array.isArray(result.json?.posts) ? result.json.posts : [],
    sugeridos: Array.isArray(result.json?.sugeridos) ? result.json.sugeridos.map(String) : [],
  };
}

/**
 * Upload da logo da identidade (acervo). Fotos de análise usam `images[]` no job — sem midia.
 * @param {string} empresaId
 * @param {File} file
 * @param {'logo' | 'foto'} [kind]
 */
export async function uploadImagemIdentidade(empresaId, file, kind = "logo") {
  if (kind !== "logo") {
    throwUserError("Upload de foto de análise inválido.", "upload");
  }
  const mime = String(file.type || "").toLowerCase();
  if (!mime.startsWith("image/")) {
    throw new Error("Envie uma imagem (PNG, JPG ou WebP).");
  }
  const { width, height } = await readImageFileDimensions(file);
  const dimErr = validateLogoIdentidadeArquivo(width, height);
  if (dimErr) throw new Error(dimErr);
  return uploadImagemMidiaComOrigem(empresaId, file, { origem_upload: "identidade_marca_logo" });
}

/**
 * @param {string} empresaId
 * @param {File} file
 * @param {{ id_pasta?: string | null, origem_upload: string }} opts
 */
async function uploadImagemMidiaComOrigem(empresaId, file, opts) {
  const base64_data = await toBase64WithoutPrefix(file);
  const result = await authApiFetchWithToken(`/empresas/${empresaId}/midias/upload-base64`, {
    method: "POST",
    body: JSON.stringify({
      id_pasta: opts.id_pasta ?? null,
      nome_arquivo: file.name,
      nome_exibicao: file.name,
      mime_type: file.type || "image/jpeg",
      tipo_midia: getTipoMidia(file),
      base64_data,
      origem_upload: opts.origem_upload,
    }),
  });
  if (!result.ok || result.networkError) {
    throwUserError(result.networkError || result.json?.error || "Falha ao enviar arquivo.", "upload");
  }
  const midia = result.json?.midia;
  if (!midia?.id_midia) throwUserError("Upload incompleto.", "upload");
  return midia;
}

/**
 * @param {string} empresaId
 */
export async function fetchPastaUploadRaiz(empresaId) {
  const result = await authApiFetchWithToken(`/empresas/${empresaId}/pastas`);
  if (!result.ok || result.networkError) return null;
  return result.json?.id_pasta_upload_raiz || null;
}

/**
 * Logo salva na identidade da marca (não inclui fotos temporárias de análise).
 * @param {string} empresaId
 */
export async function fetchMidiasIdentidade(empresaId) {
  const result = await authApiFetchWithToken(`/empresas/${empresaId}/identidade/midias`);
  if (!result.ok || result.networkError) return [];
  const list = Array.isArray(result.json?.midias) ? result.json.midias : [];
  return list.filter((m) => String(m.tipo_midia || "").toLowerCase() === "imagem");
}

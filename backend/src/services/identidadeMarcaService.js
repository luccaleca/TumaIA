import sharp from "sharp";
import { env } from "../config.js";
import {
  IDENTIDADE_CONTEXTO_NOME,
  IDENTIDADE_TIPO,
  isIdentidadeMarcaContexto,
  normalizeIdentidadeDados,
  identidadeCompletude,
  refineIdentidadeFromAnalysis,
} from "../modules/empresas/identidadeMarca.js";
import { resolverTipoETemplate } from "../modules/empresas/shared.js";
import { promptCloudJson } from "./cloudChatService.js";
import { extractBrandPaletteFromBuffer } from "./imagePaletteExtract.js";
import { fetchImageBuffer } from "./llamaVisionImage.js";
import { resolveFetchableImageUrlForMidia } from "./referenceMidiaUrls.js";
import { fetchWebsiteText } from "./websiteTextExtract.js";

/** Máximo de fotos por análise de identidade. */
export const MAX_FOTOS_ANALISE_IDENTIDADE = 12;
/** Um único call de visão cobre 3–7 fotos (evita 2º lote + consolidação lenta). */
const ANALISE_LOTE_TAMANHO = 8;
/** Lado menor = payload menor e LLM mais rápido. */
const ANALISE_MAX_LADO_PX = 768;

/**
 * Redimensiona para o modelo (lado maior ≤ 768, JPEG leve).
 * @param {Buffer} imageBuffer
 * @returns {Promise<{ buffer: Buffer, mime: string }>}
 */
async function compressImageForAnalise(imageBuffer) {
  try {
    const out = await sharp(imageBuffer, { failOn: "none" })
      .rotate()
      .resize({
        width: ANALISE_MAX_LADO_PX,
        height: ANALISE_MAX_LADO_PX,
        fit: "inside",
        withoutEnlargement: true,
      })
      .jpeg({ quality: 72, mozjpeg: true })
      .toBuffer();
    return { buffer: out, mime: "image/jpeg" };
  } catch {
    return { buffer: imageBuffer, mime: "image/jpeg" };
  }
}

/**
 * @param {import("@supabase/supabase-js").SupabaseClient} supabase
 * @param {string} idEmpresa
 */
export async function findIdentidadeContextoRow(supabase, idEmpresa) {
  const { data, error } = await supabase
    .from("contexto_empresa")
    .select(
      "id_contexto_empresa, nome, descricao, schema_json, dados_json, data_criacao, data_atualizacao",
    )
    .eq("id_empresa", idEmpresa)
    .eq("ativo", true)
    .order("data_criacao", { ascending: true });
  if (error) throw new Error(error.message);
  const rows = Array.isArray(data) ? data : [];
  return rows.find((r) => isIdentidadeMarcaContexto(r)) || null;
}

/**
 * @param {import("@supabase/supabase-js").SupabaseClient} supabase
 * @param {string} idEmpresa
 * @param {string} idUsuario
 * @param {Record<string, unknown>} dados
 */
export async function upsertIdentidadeMarca(supabase, idEmpresa, idUsuario, dados) {
  const normalized = normalizeIdentidadeDados(dados);
  const existing = await findIdentidadeContextoRow(supabase, idEmpresa);
  const descricao =
    "Identidade visual e tom de voz da marca. Usado para gerar artes e textos alinhados.";
  const schema_json = { tipo: IDENTIDADE_TIPO, versao: 1 };
  const dados_json = normalized;

  if (existing?.id_contexto_empresa) {
    const { data: updated, error } = await supabase
      .from("contexto_empresa")
      .update({
        nome: IDENTIDADE_CONTEXTO_NOME,
        descricao,
        schema_json,
        dados_json,
      })
      .eq("id_contexto_empresa", existing.id_contexto_empresa)
      .eq("id_empresa", idEmpresa)
      .select(
        "id_contexto_empresa, nome, descricao, schema_json, dados_json, data_criacao, data_atualizacao",
      )
      .maybeSingle();
    if (error) throw new Error(error.message);
    return updated;
  }

  const resolved = await resolverTipoETemplate(supabase, IDENTIDADE_TIPO);
  const { data: created, error: eIns } = await supabase
    .from("contexto_empresa")
    .insert({
      id_empresa: idEmpresa,
      id_tipo_contexto: resolved.idTipoContexto,
      id_template: resolved.idTemplate,
      criado_por_usuario_id: idUsuario,
      nome: IDENTIDADE_CONTEXTO_NOME,
      descricao,
      schema_json,
      dados_json,
      ativo: true,
    })
    .select(
      "id_contexto_empresa, nome, descricao, schema_json, dados_json, data_criacao, data_atualizacao",
    )
    .single();
  if (eIns) throw new Error(eIns.message);
  return created;
}

/**
 * @param {{
 *   empresaNome?: string,
 *   empresaDescricao?: string,
 *   siteText?: string,
 *   siteUrl?: string,
 *   midiaMeta?: { nome?: string, descricao?: string, alt_text?: string },
 *   legendaPost?: string,
 *   comImagemPixels?: boolean,
 *   paletteHint?: { primary?: string | null, secondary?: string | null, accents?: string[] },
 * }} input
 */
function buildAnalisePrompt(input) {
  const comFoto = Boolean(input.comImagemPixels);
  const parts = [
    "Você analisa identidade de marca para pequenos negócios no Brasil.",
    "Responda APENAS um JSON válido (sem markdown, sem texto fora do JSON).",
  ];

  if (comFoto) {
    parts.push(
      "Schema:",
      '{"sobre_empresa":"1-2 frases","segmento":"categoria","tom_voz":"3-6 adjetivos, vírgula","estilo_visual":"1 frase mood/layout, sem cores","assinatura_visual":"1-2 frases com o padrão fixo da marca","variacoes_campanha":"1 frase com o que pode mudar por campanha","regras_repeticao":"1 frase com regras recorrentes de layout","estrategia_cor_campanha":"1 frase explicando como variar a cor por produto/campanha","evitar":"2-4 itens curtos","publico":"público-alvo","exemplo_frase_marca":"máx 8 palavras","cores_marca":["#RRGGBB"],"layouts":[{"nome":"curto","descricao":"1 frase","espacos_texto":["categoria","preço"]}],"kit_visual":{"fundo":"","estilo_foto":{"resumo":"","enquadramento":"Close|...","angulo":"","iluminacao":"Luz natural|...","fundo":"Fundo claro|...","temperatura_cor":"","presenca":"Sem pessoas|...","edicao_filtros":"Cores fiéis|...","graficos_sobrepostos":"Logo no canto|...","confianca":"alta|media|baixa"},"tipografia":{"descricao":"estilo tipográfico","categoria":"serif|sans-serif|script|display","peso":"bold|regular","caixa":"normal|alta","sugestoes":[{"google_font":"Inter","motivo":"parecida"}],"escolhida":"Inter","confianca":"alta|media|baixa"},"posicao_logo":"","hierarquia_texto":"","formato_preco":"R$ 00,00"},"evidencias":{"total_posts":12,"cores":{"#RRGGBB":{"posts":[0,1,2],"pct":75}},"tipografia":{"posts":[0,1],"confianca":"media"},"estilo_foto":{"posts":[0,2],"confianca":"alta"},"logo":{"posts":[0],"confianca":"alta"},"tom_voz":{"posts":[],"confianca":"media"},"publico":{"posts":[],"confianca":"media"},"sobre_empresa":{"posts":[],"confianca":"media"},"evitar":{"posts":[],"confianca":"media"}}}',
      "cores_marca: obrigatório, 4 a 6 hex — logo, botões, fundos e textos da interface (inclua branco/preto se forem da UI).",
      "evitar: exemplos do que não colocar nas artes (fotos genéricas, fontes difíceis). Não repita estas instruções.",
      "estilo_visual: mood e layout (limpo, premium, divertido…) — sem hex, sem nomes de cor (verde, azul…); cores vão só em cores_marca.",
      "assinatura_visual: extraia o que se repete na marca (tipografia, contraste, protagonismo do produto, posição do logo, composição).",
      "variacoes_campanha: descreva o que pode mudar sem perder a identidade (cor da campanha, fundo temático, CTA, selo, props).",
      "regras_repeticao: diga as regras reutilizáveis da peça, sem copiar um post específico.",
      "estrategia_cor_campanha: explique como a marca varia a cor por produto/campanha usando a paleta base; pode citar hex base como #FFFFFF se fizer sentido.",
      "layouts: 2 a 4 estruturas que se repetem nos posts (nome curto, descrição, espaços de texto como categoria/sabor/preço/validade/selo).",
      "kit_visual.tipografia: objeto — descreva o estilo; sugira 1–3 Google Fonts parecidas quando não reconhecer a fonte exata (NÃO invente o nome da fonte original). escolhida = a melhor sugestão. confianca baixa se for só estimativa.",
      "kit_visual.estilo_foto: objeto com resumo + campos curtos (enquadramento, iluminacao, fundo, presenca, etc.).",
      "kit_visual: também fundo, posicao_logo, hierarquia_texto, formato_preco.",
      "evidencias: para cada cor e campo, liste índices 0-based dos posts desta análise onde aquilo aparece + pct estimado de uso da cor (0–100).",
    );
    const hintHexes = [
      input.paletteHint?.primary,
      input.paletteHint?.secondary,
      ...(Array.isArray(input.paletteHint?.accents) ? input.paletteHint.accents : []),
    ].filter(Boolean);
    if (hintHexes.length) {
      parts.push(
        "Sugestão automática por pixels (confirme ou corrija em cores_marca com o que você vê):",
        hintHexes.join(", "),
      );
    }
  } else {
    parts.push(
      "Schema:",
      '{"sobre_empresa":"","segmento":"","tom_voz":"","estilo_visual":"","assinatura_visual":"","variacoes_campanha":"","regras_repeticao":"","estrategia_cor_campanha":"","evitar":"","publico":"","cor_primaria":"#RRGGBB ou vazio","cor_secundaria":"#RRGGBB ou vazio","exemplo_frase_marca":""}',
      "cor_primaria/cor_secundaria: só se o site ou texto citar cores de forma clara.",
    );
  }

  parts.push(
    "Regras gerais:",
    "- Português BR; específico ao material; não invente CNPJ, endereço ou prêmios.",
    "- tom_voz: adjetivos separados por vírgula.",
    "- evitar: frases curtas para quem cria artes — nunca copie o texto deste prompt.",
    "- exemplo_frase_marca: frase curta no tom da marca.",
    "- Não descreva layout exato de um post; extraia identidade reutilizável.",
  );
  if (input.empresaNome) parts.push(`\nNome fantasia: ${input.empresaNome}`);
  if (input.empresaDescricao) parts.push(`\nCadastro empresa: ${input.empresaDescricao.slice(0, 800)}`);
  if (input.siteUrl) parts.push(`\nSite: ${input.siteUrl}`);
  if (input.siteText) parts.push(`\nTexto do site:\n${input.siteText.slice(0, 6000)}`);
  if (input.midiaMeta) {
    const rotulo = input.comImagemPixels
      ? "\nImagem de referência (metadados do acervo — complemento ao que você vê na imagem):"
      : "\nPost/imagem de referência (só metadados — NÃO copiar layout):";
    parts.push(
      rotulo,
      `nome: ${input.midiaMeta.nome || "—"}`,
      `descrição: ${input.midiaMeta.descricao || "—"}`,
      `alt: ${input.midiaMeta.alt_text || "—"}`,
    );
  }
  if (input.legendaPost) parts.push(`\nLegenda do post:\n${input.legendaPost.slice(0, 1500)}`);
  if (!input.siteText && !input.midiaMeta && !input.legendaPost) {
    parts.push("\nPoucos dados: infira o mínimo a partir do cadastro da empresa.");
  }
  return parts.join("\n");
}

/**
 * @param {import("@supabase/supabase-js").SupabaseClient} supabase
 * @param {string} idEmpresa
 * @param {{
 *   site_url?: string,
 *   id_midia?: string,
 *   legenda_post?: string,
 *   image_base64?: string,
 *   mime_type?: string,
 *   nome_arquivo?: string,
 * }} opts
 * @param {Record<string, unknown> | null} empresaRow
 */
export async function analisarIdentidadeMarca(supabase, idEmpresa, opts, empresaRow) {
  if (!String(env.CHAT_CLOUD_API_KEY || "").trim()) {
    console.error("identidadeMarca: CHAT_CLOUD_API_KEY ausente");
    throw new Error("Não conseguimos analisar as imagens. Tente de novo em alguns segundos.");
  }

  let siteText;
  // Só lê site quando pedido explicitamente (passo separado do job).
  // Não puxar site_empresa automaticamente na análise de foto — URL inválida quebrava todas as imagens.
  let siteUrl = opts.site_url ? String(opts.site_url).trim() : "";
  if (siteUrl) {
    try {
      const fetched = await fetchWebsiteText(siteUrl);
      siteText = fetched.text;
      siteUrl = fetched.url;
    } catch (err) {
      const hasImage = Boolean(String(opts.id_midia || "").trim() || String(opts.image_base64 || "").trim());
      if (!hasImage) throw err;
      console.warn(
        "identidadeMarca.site:",
        err instanceof Error ? err.message : err,
      );
      siteText = undefined;
      siteUrl = "";
    }
  }

  let midiaMeta = null;
  let imageDataUrl = null;
  /** @type {{ primary: string | null, secondary: string | null } | null} */
  let paletteFromPixels = null;
  const imageB64 = opts.image_base64 ? String(opts.image_base64).trim() : "";
  const idMidia = opts.id_midia ? String(opts.id_midia).trim() : "";

  if (imageB64) {
    let imageBuffer;
    try {
      imageBuffer = Buffer.from(imageB64, "base64");
    } catch {
      throw new Error("image_base64 inválido.");
    }
    if (!imageBuffer.length) throw new Error("Imagem vazia.");
    const mime = String(opts.mime_type || "image/jpeg")
      .trim()
      .toLowerCase()
      .split(";")[0];
    const safeMime = mime.startsWith("image/") ? mime : "image/jpeg";
    imageDataUrl = `data:${safeMime};base64,${imageBuffer.toString("base64")}`;
    midiaMeta = {
      nome: String(opts.nome_arquivo ?? "").trim() || "Imagem para análise",
      descricao: "",
      alt_text: "",
    };
    try {
      paletteFromPixels = await extractBrandPaletteFromBuffer(imageBuffer);
    } catch (err) {
      console.warn("identidadeMarca.palette:", err instanceof Error ? err.message : err);
    }
  } else if (idMidia) {
    const { data: midia, error } = await supabase
      .from("midia")
      .select(
        "id_midia, nome_exibicao, descricao, alt_text, tipo_midia, caminho_storage, url_arquivo",
      )
      .eq("id_empresa", idEmpresa)
      .eq("id_midia", idMidia)
      .eq("ativo", true)
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!midia) throw new Error("Mídia de referência não encontrada.");
    if (String(midia.tipo_midia || "").toLowerCase() !== "imagem") {
      throw new Error("Selecione uma imagem do acervo para análise.");
    }
    midiaMeta = {
      nome: String(midia.nome_exibicao ?? "").trim(),
      descricao: String(midia.descricao ?? "").trim(),
      alt_text: String(midia.alt_text ?? "").trim(),
    };
    const imageUrl = await resolveFetchableImageUrlForMidia(supabase, midia);
    const { buffer: imageBuffer, mime } = await fetchImageBuffer(imageUrl);
    imageDataUrl = `data:${mime};base64,${imageBuffer.toString("base64")}`;
    try {
      paletteFromPixels = await extractBrandPaletteFromBuffer(imageBuffer);
    } catch (err) {
      console.warn("identidadeMarca.palette:", err instanceof Error ? err.message : err);
    }
  }

  const legendaPost = String(opts.legenda_post ?? "").trim();
  if (!siteText && !imageDataUrl && !legendaPost && !empresaRow?.descricao) {
    throw new Error("Informe o site, uma imagem ou a legenda de um post.");
  }

  const comImagemPixels = Boolean(imageDataUrl);
  const prompt = buildAnalisePrompt({
    empresaNome: empresaRow ? String(empresaRow.nome_fantasia ?? "") : "",
    empresaDescricao: empresaRow ? String(empresaRow.descricao ?? "") : "",
    siteText,
    siteUrl,
    midiaMeta,
    legendaPost,
    comImagemPixels,
    paletteHint: paletteFromPixels,
  });

  // Mesmo motor do chat (CHAT_CLOUD / grok-4.6) — sem XAI_API_KEY extra.
  const { parsed, model: modelUsed } = await promptCloudJson(prompt, {
    imageDataUrl: comImagemPixels ? imageDataUrl : null,
  });

  const sugestao = refineIdentidadeFromAnalysis(
    typeof parsed === "object" && parsed ? parsed : {},
    paletteFromPixels,
    empresaRow,
  );

  const sugestaoFinal = normalizeIdentidadeDados({
    ...sugestao,
    id_midia_referencia_analise: idMidia && !imageB64 ? idMidia : undefined,
    legenda_referencia: legendaPost || undefined,
  });

  return {
    sugestao: sugestaoFinal,
    completude: identidadeCompletude(sugestaoFinal),
    fontes: {
      site: Boolean(siteText),
      midia: Boolean(idMidia),
      midia_visao: comImagemPixels,
      paleta_pixels: Boolean(paletteFromPixels?.primary),
      legenda: Boolean(legendaPost),
    },
    modelo: modelUsed,
  };
}

/**
 * Carrega data URL + paleta de uma mídia.
 * @param {import("@supabase/supabase-js").SupabaseClient} supabase
 * @param {string} idEmpresa
 * @param {string} idMidia
 */
async function loadMidiaImageForAnalise(supabase, idEmpresa, idMidia) {
  const { data: midia, error } = await supabase
    .from("midia")
    .select("id_midia, nome_exibicao, descricao, alt_text, tipo_midia, caminho_storage, url_arquivo")
    .eq("id_empresa", idEmpresa)
    .eq("id_midia", idMidia)
    .eq("ativo", true)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!midia) throw new Error("Mídia de referência não encontrada.");
  if (String(midia.tipo_midia || "").toLowerCase() !== "imagem") {
    throw new Error("Selecione uma imagem do acervo para análise.");
  }
  const imageUrl = await resolveFetchableImageUrlForMidia(supabase, midia);
  const { buffer: imageBuffer, mime } = await fetchImageBuffer(imageUrl);
  let paletteFromPixels = null;
  try {
    paletteFromPixels = await extractBrandPaletteFromBuffer(imageBuffer);
  } catch (err) {
    console.warn("identidadeMarca.palette:", err instanceof Error ? err.message : err);
  }
  return {
    midia,
    imageDataUrl: `data:${mime};base64,${imageBuffer.toString("base64")}`,
    paletteFromPixels,
  };
}

/**
 * @param {Buffer} imageBuffer
 * @param {{ mime_type?: string, nome_arquivo?: string, descricao?: string, alt_text?: string, id_midia?: string | null }} meta
 */
async function prepareAnaliseImageFromBuffer(imageBuffer, meta = {}) {
  if (!Buffer.isBuffer(imageBuffer) || !imageBuffer.length) {
    throw new Error("Imagem vazia.");
  }
  let paletteFromPixels = null;
  try {
    paletteFromPixels = await extractBrandPaletteFromBuffer(imageBuffer);
  } catch (err) {
    console.warn("identidadeMarca.palette:", err instanceof Error ? err.message : err);
  }
  const compressed = await compressImageForAnalise(imageBuffer);
  return {
    midia: {
      id_midia: meta.id_midia ? String(meta.id_midia) : null,
      nome_exibicao: String(meta.nome_arquivo || "Imagem").trim() || "Imagem",
      descricao: String(meta.descricao || "").trim(),
      alt_text: String(meta.alt_text || "").trim(),
    },
    imageDataUrl: `data:${compressed.mime};base64,${compressed.buffer.toString("base64")}`,
    paletteFromPixels,
  };
}

/**
 * Análise de várias imagens: 1 chamada multi-imagem, ou paralelo + consolidação.
 * Aceita midia_ids (acervo) OU images com buffers (temp/base64) — nunca grava midia.
 * @param {import("@supabase/supabase-js").SupabaseClient} supabase
 * @param {string} idEmpresa
 * @param {{
 *   midia_ids?: string[],
 *   images?: Array<{
 *     buffer: Buffer,
 *     mime_type?: string,
 *     nome_arquivo?: string,
 *     legenda?: string,
 *     id_midia?: string | null,
 *   }>,
 *   legenda_post?: string,
 *   onProgress?: (fase: string, detalhe?: Record<string, unknown>) => void | Promise<void>,
 * }} opts
 * @param {Record<string, unknown> | null} empresaRow
 */
export async function analisarIdentidadeMarcaLote(supabase, idEmpresa, opts, empresaRow) {
  if (!String(env.CHAT_CLOUD_API_KEY || "").trim()) {
    console.error("identidadeMarca: CHAT_CLOUD_API_KEY ausente");
    throw new Error("Não conseguimos analisar as imagens. Tente de novo em alguns segundos.");
  }

  const midiaIds = [
    ...new Set((opts.midia_ids || []).map((id) => String(id || "").trim()).filter(Boolean)),
  ].slice(0, MAX_FOTOS_ANALISE_IDENTIDADE);
  const inlineImages = Array.isArray(opts.images)
    ? opts.images.slice(0, MAX_FOTOS_ANALISE_IDENTIDADE)
    : [];
  if (midiaIds.length && inlineImages.length) {
    throw new Error("Use midia_ids ou images, não os dois.");
  }
  if (!midiaIds.length && !inlineImages.length) {
    throw new Error("Informe ao menos uma imagem para análise.");
  }

  const legendaPost = String(opts.legenda_post ?? "").trim();
  await opts.onProgress?.("extraindo_cores", { pct: 12 });

  const loaded = [];
  const totalEntrada = midiaIds.length || inlineImages.length;
  if (midiaIds.length) {
    for (let i = 0; i < midiaIds.length; i++) {
      const id = midiaIds[i];
      await opts.onProgress?.("preparando_imagens", {
        pct: 14 + Math.round((i / Math.max(1, totalEntrada)) * 8),
        foto: i + 1,
        total: totalEntrada,
      });
      const item = await loadMidiaImageForAnalise(supabase, idEmpresa, id);
      // Recomprime data URL se veio do acervo sem compressão.
      if (item.imageDataUrl?.startsWith("data:")) {
        const b64 = item.imageDataUrl.split(",")[1] || "";
        try {
          const buf = Buffer.from(b64, "base64");
          const compressed = await compressImageForAnalise(buf);
          item.imageDataUrl = `data:${compressed.mime};base64,${compressed.buffer.toString("base64")}`;
        } catch {
          /* mantém original */
        }
      }
      loaded.push(item);
    }
  } else {
    for (let i = 0; i < inlineImages.length; i++) {
      const img = inlineImages[i];
      await opts.onProgress?.("preparando_imagens", {
        pct: 14 + Math.round((i / Math.max(1, totalEntrada)) * 8),
        foto: i + 1,
        total: totalEntrada,
      });
      loaded.push(
        await prepareAnaliseImageFromBuffer(img.buffer, {
          mime_type: img.mime_type,
          nome_arquivo: img.nome_arquivo,
          descricao: img.legenda,
          id_midia: img.id_midia || null,
        }),
      );
    }
  }

  await opts.onProgress?.("preparando_imagens", { pct: 22, total: loaded.length });

  const paletteMerge = {
    primary: loaded.map((l) => l.paletteFromPixels?.primary).find(Boolean) || null,
    secondary: loaded.map((l) => l.paletteFromPixels?.secondary).find(Boolean) || null,
    accents: loaded.flatMap((l) =>
      Array.isArray(l.paletteFromPixels?.accents) ? l.paletteFromPixels.accents : [],
    ),
  };

  const basePromptInput = {
    empresaNome: empresaRow ? String(empresaRow.nome_fantasia ?? "") : "",
    empresaDescricao: empresaRow ? String(empresaRow.descricao ?? "") : "",
    siteText: undefined,
    siteUrl: "",
    midiaMeta: {
      nome: `${loaded.length} imagens de referência`,
      descricao: loaded
        .map((l) => String(l.midia.descricao || "").trim())
        .filter(Boolean)
        .join(" | ")
        .slice(0, 800),
      alt_text: "",
    },
    legendaPost,
    comImagemPixels: true,
    paletteHint: paletteMerge,
  };

  let parsed;
  let modelUsed = "";

  /** @type {unknown[]} */
  const parciais = [];
  const batches = [];
  for (let i = 0; i < loaded.length; i += ANALISE_LOTE_TAMANHO) {
    batches.push(loaded.slice(i, i + ANALISE_LOTE_TAMANHO));
  }

  try {
    for (let bi = 0; bi < batches.length; bi++) {
      const batch = batches[bi];
      await opts.onProgress?.("lendo_imagens", {
        total: loaded.length,
        lote: bi + 1,
        lotes: batches.length,
        no_lote: batch.length,
        pct: Math.round(25 + (57 * bi) / Math.max(1, batches.length)),
      });
      const prompt = buildAnalisePrompt({
        ...basePromptInput,
        midiaMeta: {
          nome: `Lote ${bi + 1}/${batches.length} — ${batch.length} imagens (índices ${bi * ANALISE_LOTE_TAMANHO}–${bi * ANALISE_LOTE_TAMANHO + batch.length - 1})`,
          descricao: basePromptInput.midiaMeta.descricao,
          alt_text: "",
        },
      });
      const out = await promptCloudJson(prompt, {
        imageDataUrls: batch.map((l) => l.imageDataUrl),
      });
      parciais.push(out.parsed);
      modelUsed = out.model;
      await opts.onProgress?.("lote_ok", {
        total: loaded.length,
        lote: bi + 1,
        lotes: batches.length,
        no_lote: batch.length,
        pct: Math.round(25 + (57 * (bi + 1)) / Math.max(1, batches.length)),
      });
    }

    if (parciais.length === 1) {
      parsed = parciais[0];
    } else {
      await opts.onProgress?.("identificando_layouts", { pct: 88 });
      const consolidatePrompt = [
        "Consolide as análises parciais de identidade de marca num ÚNICO JSON final.",
        "Schema igual ao de análise com imagem (inclui layouts 2-4, kit_visual tipografia/estilo_foto objetos e evidencias).",
        "Ajuste evidencias.cores e posts para índices 0-based no conjunto completo das imagens.",
        "Mescle sem inventar dados que não apareçam em nenhuma parcial.",
        "Parciais:",
        JSON.stringify(parciais).slice(0, 14000),
      ].join("\n");
      const out = await promptCloudJson(consolidatePrompt, {});
      parsed = out.parsed;
      modelUsed = out.model;
    }
  } catch (multiErr) {
    console.warn(
      "identidadeMarca.lote.multi:",
      multiErr instanceof Error ? multiErr.message : multiErr,
    );
    const fallbackParciais = await Promise.all(
      loaded.map(async (item) => {
        const prompt = buildAnalisePrompt({
          ...basePromptInput,
          midiaMeta: {
            nome: String(item.midia.nome_exibicao || "").trim(),
            descricao: String(item.midia.descricao || "").trim(),
            alt_text: String(item.midia.alt_text || "").trim(),
          },
          paletteHint: item.paletteFromPixels,
        });
        const out = await promptCloudJson(prompt, { imageDataUrl: item.imageDataUrl });
        return out.parsed;
      }),
    );
    await opts.onProgress?.("identificando_layouts");
    const consolidatePrompt = [
      "Consolide as análises parciais de identidade de marca num ÚNICO JSON final.",
      "Schema igual ao de análise com imagem (inclui layouts 2-4, kit_visual e evidencias).",
      "Mescle sem inventar dados que não apareçam em nenhuma parcial.",
      "Parciais:",
      JSON.stringify(fallbackParciais).slice(0, 14000),
    ].join("\n");
    const out = await promptCloudJson(consolidatePrompt, {});
    parsed = out.parsed;
    modelUsed = out.model;
  }

  await opts.onProgress?.("identificando_layouts");

  const sugestao = refineIdentidadeFromAnalysis(
    typeof parsed === "object" && parsed ? parsed : {},
    paletteMerge,
    empresaRow,
  );

  const firstMidiaUuid = midiaIds[0] || null;
  const sugestaoFinal = normalizeIdentidadeDados({
    ...sugestao,
    ...(firstMidiaUuid ? { id_midia_referencia_analise: firstMidiaUuid } : {}),
    legenda_referencia: legendaPost || undefined,
  });

  return {
    sugestao: sugestaoFinal,
    completude: identidadeCompletude(sugestaoFinal),
    fontes: {
      site: false,
      midia: Boolean(midiaIds.length),
      midia_visao: true,
      paleta_pixels: Boolean(paletteMerge.primary),
      legenda: Boolean(legendaPost),
      lote: true,
      midia_count: loaded.length,
    },
    modelo: modelUsed,
  };
}

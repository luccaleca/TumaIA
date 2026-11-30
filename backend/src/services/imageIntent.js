import {
  buildResumoVisual,
  resolveActivePedidoHint,
  resolveFraseNaImagem,
  resolvePedidoCliente,
} from "./imageHeadline.js";
import { pruneProposalMidiasToPedido } from "./productMentionMatch.js";
import { pickCreationUserMessage } from "./productAcervoResolve.js";

const PRECO_BRL = /R\$\s?\d+(?:[.,]\d+)*/gi;
const semEspacos = (s) => String(s).replace(/\s+/g, "").toLowerCase();

/**
 * Edição que o cliente fez no cartão de confirmação vale mais que a mensagem original:
 * troca o preço antigo, fixa a frase da arte e acrescenta detalhes e cores ao pedido.
 *
 * @param {string} pedido
 * @param {string} fraseNaImagem
 * @param {Record<string, unknown> | null | undefined} ajustes
 */
export function aplicarAjustesDoCliente(pedido, fraseNaImagem, ajustes) {
  if (!ajustes || typeof ajustes !== "object") return { pedido, fraseNaImagem };
  const de = typeof ajustes.preco_de === "string" ? ajustes.preco_de.trim() : "";
  const para = typeof ajustes.preco_para === "string" ? ajustes.preco_para.trim() : "";
  const frase = typeof ajustes.frase === "string" ? ajustes.frase.trim() : "";
  const detalhes = typeof ajustes.detalhes === "string" ? ajustes.detalhes.trim() : "";
  // Só entram no pedido as cores que o cliente de fato trocou; as da marca já vão no bloco da identidade.
  const cores =
    ajustes.cores_alteradas === true && Array.isArray(ajustes.cores)
      ? ajustes.cores.filter((c) => /^#[0-9a-f]{6}$/i.test(String(c)))
      : [];

  let texto = String(pedido || "");
  if (de && para && semEspacos(de) !== semEspacos(para)) {
    texto = texto.replace(PRECO_BRL, (achado) => (semEspacos(achado) === semEspacos(de) ? para : achado));
  }
  const destaque = typeof ajustes.preco_destaque === "string" ? ajustes.preco_destaque.trim() : "";
  const extras = [
    frase ? `Texto na arte (ajuste do cliente, vale mais que o pedido acima): «${frase}».` : "",
    detalhes ? `Detalhes pedidos pelo cliente: ${detalhes}.` : "",
    cores.length ? `Cores da arte: ${cores.join(", ")}.` : "",
    destaque ? `Preço em destaque na arte: ${destaque}.` : "",
  ].filter(Boolean);
  return {
    pedido: [texto, ...extras].filter(Boolean).join("\n"),
    fraseNaImagem: frase || fraseNaImagem,
  };
}

function contextIdFromRow(row) {
  return String(row?.id_contexto_empresa ?? "").trim();
}

function contextSchemaTipo(row) {
  if (row?.schema_json && typeof row.schema_json === "object" && row.schema_json.tipo) {
    return String(row.schema_json.tipo).trim();
  }
  if (row?.dados_json && typeof row.dados_json === "object" && row.dados_json.tipo) {
    return String(row.dados_json.tipo).trim();
  }
  return "";
}

function normalizeMatchedContext(row, reason = "confirmado_no_fluxo") {
  if (!row || typeof row !== "object") return null;
  const id = contextIdFromRow(row);
  const nome = String(row?.nome ?? "").trim();
  if (!id || !nome) return null;
  return {
    id_contexto_empresa: id,
    nome,
    tipo_schema: contextSchemaTipo(row),
    reason,
  };
}

function findContextRowById(contextoRows, id) {
  const wanted = String(id || "").trim();
  if (!wanted) return null;
  return (Array.isArray(contextoRows) ? contextoRows : []).find(
    (row) => contextIdFromRow(row) === wanted,
  ) || null;
}

function uniqueContextRows(contextoRows, selectedRow = null) {
  const rows = Array.isArray(contextoRows) ? contextoRows : [];
  if (!selectedRow) return rows;
  const selectedId = contextIdFromRow(selectedRow);
  if (!selectedId) return rows;
  return [selectedRow, ...rows.filter((row) => contextIdFromRow(row) !== selectedId)];
}

function buildSelectionHint(proposal, pedido, fraseNaImagem, matchedContexto) {
  const parts = [];
  if (pedido) parts.push(`pedido: ${pedido}`);
  if (fraseNaImagem) parts.push(`frase: ${fraseNaImagem}`);
  if (matchedContexto?.nome) parts.push(`contexto: ${matchedContexto.nome}`);
  if (proposal?.hero_product?.nome_exibicao) {
    parts.push(`hero: ${String(proposal.hero_product.nome_exibicao).trim()}`);
  }
  if (proposal?.arte_brief?.tema) parts.push(`tema: ${String(proposal.arte_brief.tema).trim()}`);
  return parts.join(" | ").slice(0, 900);
}

function normalizeHeroProduct(proposal) {
  const proposalObj = proposal && typeof proposal === "object" ? proposal : {};
  const refs = Array.isArray(proposalObj.midias_referenced) ? proposalObj.midias_referenced : [];
  const refById = new Map(
    refs
      .filter((item) => item && typeof item === "object")
      .map((item) => [String(item.id_midia ?? "").trim(), item]),
  );
  const raw =
    proposalObj.hero_product && typeof proposalObj.hero_product === "object" ? proposalObj.hero_product : null;
  const rawId = raw && typeof raw.id_midia === "string" ? raw.id_midia.trim() : "";
  const rawName = raw && typeof raw.nome_exibicao === "string" ? raw.nome_exibicao.trim() : "";
  const rawReason = raw && typeof raw.reason === "string" ? raw.reason.trim() : "";
  if (rawId && refById.has(rawId)) {
    const row = refById.get(rawId);
    return {
      id_midia: rawId,
      nome_exibicao: String(row?.nome_exibicao ?? rawName ?? "Mídia").trim() || "Mídia",
      reason: rawReason || "confirmado_no_fluxo",
    };
  }
  if (refs.length) {
    const first = refs[0];
    return {
      id_midia: String(first.id_midia ?? "").trim() || null,
      nome_exibicao: String(first.nome_exibicao ?? rawName ?? "Mídia").trim() || "Mídia",
      reason: rawReason || "primeira_referencia",
    };
  }
  if (rawId || rawName) {
    return {
      id_midia: rawId || null,
      nome_exibicao: rawName || "Mídia",
      reason: rawReason || "confirmado_no_fluxo",
    };
  }
  return null;
}

/**
 * Fonte única de verdade para a intenção visual usada na prévia.
 *
 * @param {{
 *   history?: Array<{ role: string, content: string }>,
 *   postContextProposal?: Record<string, unknown> | null,
 *   contextoRows?: Array<Record<string, unknown>>,
 *   focusContextoId?: string | null,
 *   midiaRows?: Array<Record<string, unknown>>,
 * }} opts
 */
export function buildConfirmedImageIntent(opts = {}) {
  const history = Array.isArray(opts.history) ? opts.history : [];
  const contextoRows = Array.isArray(opts.contextoRows) ? opts.contextoRows : [];
  const midiaRows = Array.isArray(opts.midiaRows) ? opts.midiaRows : [];
  const pedidoHint = resolveActivePedidoHint(history, {
    proposal: opts.postContextProposal,
  });
  // Poda de mídia usa a mensagem natural, não o hint composto de briefing.
  const productPedidoHint = pickCreationUserMessage(history, "") || pedidoHint;
  const baseProposal = pruneProposalMidiasToPedido(
    opts.postContextProposal && typeof opts.postContextProposal === "object"
      ? { ...opts.postContextProposal }
      : {},
    midiaRows,
    productPedidoHint,
  );

  const matchedContexto = null;

  const postContextProposal = {
    ...baseProposal,
    matched_contexto: null,
  };
  const heroProduct = normalizeHeroProduct(postContextProposal);
  if (heroProduct) {
    postContextProposal.hero_product = heroProduct;
  }

  const prioritizedContextRows = contextoRows;
  const rawPedido = pickCreationUserMessage(history, "");
  const pedidoBase =
    rawPedido || pedidoHint || resolvePedidoCliente(postContextProposal, history, 2000) || "";
  const fraseBase = resolveFraseNaImagem(postContextProposal, history, prioritizedContextRows) || "";
  const { pedido, fraseNaImagem } = aplicarAjustesDoCliente(
    pedidoBase,
    fraseBase,
    postContextProposal.ajustes_do_cliente,
  );
  const resumoVisual = buildResumoVisual(postContextProposal, history, pedido);
  const selectionHint = buildSelectionHint(postContextProposal, pedido, fraseNaImagem, matchedContexto);

  return {
    pedido,
    fraseNaImagem,
    resumoVisual,
    matchedContexto,
    heroProduct,
    matchedContextRow: null,
    contextoRows: prioritizedContextRows,
    selectionHint,
    postContextProposal,
  };
}

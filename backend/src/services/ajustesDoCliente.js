/**
 * Ajustes que o cliente faz no resumo ANTES de gerar a imagem (texto, preço, detalhes, cores).
 * Espelha `aplicarEdicaoNoSuplemento` do painel (frontend/app/painel/chat/chatImageConfirmUtils.js),
 * para o WhatsApp e o painel terem o mesmo comportamento. O resultado fica em
 * `proposta.ajustes_do_cliente`, que o prompt da imagem lê (imageIntent.js).
 */

import { nomeAproximadoDaCor } from "../modules/empresas/identidadeMarca.js";
import { FRASE_NA_IMAGEM_MAX, limitarFraseNaImagem } from "./imageHeadline.js";

export const FRASE_NA_ARTE_MAX = FRASE_NA_IMAGEM_MAX;

const PRECO = /R\$\s?\d+(?:[.,]\d+)*/i;
const PRECO_GLOBAL = /R\$\s?\d+(?:[.,]\d+)*/gi;
const HEX = /^#[0-9a-f]{6}$/i;
const semEspaco = (s) => String(s).replace(/\s+/g, "").toLowerCase();

/** «R$ 175 em destaque» / «175» → «R$ 175». Vazio se não houver valor. */
export function normalizarPrecoReais(raw) {
  const t = String(raw ?? "").trim();
  const comCifrao = t.match(/R\$\s*\d+(?:[.,]\d+)*/i);
  if (comCifrao) return comCifrao[0].replace(/R\$\s*/i, "R$ ");
  const soNumero = t.match(/^\s*(\d{1,6}(?:[.,]\d{1,2})?)\s*(?:em destaque.*)?$/i);
  if (soNumero) return `R$ ${soNumero[1]}`;
  return "";
}

function precosNoTexto(texto) {
  return String(texto ?? "").match(PRECO_GLOBAL) || [];
}

function textoTemPreco(texto, preco) {
  const alvo = semEspaco(preco);
  return Boolean(alvo) && precosNoTexto(texto).some((p) => semEspaco(p) === alvo);
}

/**
 * Qual valor entra em destaque na arte. Prefere o que o cliente marcou; senão o da oferta
 * («de R$ 300 por R$ 175» → 175), não o primeiro R$ do texto.
 */
export function precoEmDestaqueDoTexto(texto, preferido = "") {
  const pref = normalizarPrecoReais(preferido);
  if (pref) return pref;
  const t = String(texto ?? "");
  const dePor = t.match(
    /\bde\s+(R\$\s*\d+(?:[.,]\d+)*)\s+por(?:\s+(?:apenas|s[oó]|somente))?\s+(R\$\s*\d+(?:[.,]\d+)*)/i,
  );
  if (dePor) return normalizarPrecoReais(dePor[2]);
  const por = t.match(/\bpor(?:\s+(?:apenas|s[oó]|somente))?\s*(R\$\s*\d+(?:[.,]\d+)*)/i);
  if (por) return normalizarPrecoReais(por[1]);
  const todos = precosNoTexto(t);
  if (todos.length) return normalizarPrecoReais(todos[todos.length - 1]);
  return "";
}

function mesmoConjunto(a, b) {
  const x = a.map((c) => c.toUpperCase());
  const y = b.map((c) => c.toUpperCase());
  return x.length === y.length && x.every((c) => y.includes(c));
}

function uniqHex(lista) {
  const out = [];
  for (const c of lista) {
    const u = String(c).toUpperCase();
    if (HEX.test(u) && !out.includes(u)) out.push(u);
  }
  return out;
}

function familiaDaCor(hex) {
  const nome = nomeAproximadoDaCor(hex);
  if (!nome) return "";
  const partes = String(nome).toLowerCase().split(/\s+/);
  return partes[partes.length - 1] || "";
}

function filtrarCores(lista, remover) {
  const hexes = new Set(remover.map((c) => String(c).toUpperCase()));
  const familias = new Set(remover.map((c) => familiaDaCor(c)).filter(Boolean));
  return lista.filter((c) => {
    const u = String(c).toUpperCase();
    if (hexes.has(u)) return false;
    const fam = familiaDaCor(c);
    return !fam || !familias.has(fam);
  });
}

function trocarPreco(texto, de, para) {
  if (typeof texto !== "string" || !texto) return texto;
  return texto.replace(PRECO_GLOBAL, (achado) => {
    if (semEspaco(achado) !== semEspaco(de)) return achado;
    return /\s/.test(achado) ? para.replace(/R\$\s?/i, "R$ ") : para.replace(/R\$\s?/i, "R$");
  });
}

/**
 * Aplica um ajuste na proposta. Campo omitido (`undefined`) mantém o valor atual.
 * Trocar o valor em reais na frase troca o preço antigo em todos os campos da proposta.
 *
 * @param {Record<string, unknown>} proposta
 * @param {{ frase?: string, detalhes?: string, cores?: string[], coresRemover?: string[], preco?: string }} edits
 */
export function aplicarEdicaoNaProposta(proposta, edits = {}) {
  const atual = proposta && typeof proposta === "object" ? proposta : {};
  const brief = atual.arte_brief && typeof atual.arte_brief === "object" ? atual.arte_brief : {};
  const antes =
    atual.ajustes_do_cliente && typeof atual.ajustes_do_cliente === "object" ? atual.ajustes_do_cliente : {};

  let frase = edits.frase === undefined ? "" : limitarFraseNaImagem(String(edits.frase).trim());
  const fraseFinal = frase || String(atual.frase_na_imagem ?? "");

  const detalhes =
    edits.detalhes === undefined ? String(antes.detalhes ?? brief.observacoes ?? "") : String(edits.detalhes).trim().slice(0, 300);

  const validas = (lista) => (Array.isArray(lista) ? lista : []).filter((c) => HEX.test(String(c)));
  const coresDoBrief = validas(brief.cores);
  const coresOriginais = validas(antes.cores_originais).length ? validas(antes.cores_originais) : coresDoBrief;
  const coresBase = validas(antes.cores).length ? validas(antes.cores) : coresDoBrief;
  const coresNovas = validas(edits.cores);
  const coresRemover = validas(edits.coresRemover);
  let cores;
  if (coresNovas.length && !coresRemover.length) {
    cores = coresNovas;
  } else {
    cores = coresNovas.length ? uniqHex([...coresBase, ...coresNovas]) : [...coresBase];
    if (coresRemover.length) {
      const filtradas = filtrarCores(cores, coresRemover);
      cores = filtradas.length ? filtradas : cores;
    }
  }
  const coresAlteradas = cores.length > 0 && coresOriginais.length > 0 && !mesmoConjunto(cores, coresOriginais);

  const fontePrecos = [atual.frase_na_imagem, brief.tema, atual.intent_summary, brief.texto]
    .map((t) => String(t ?? ""))
    .join(" ");
  const precoAntigo = precoEmDestaqueDoTexto(fontePrecos, String(antes.preco_destaque || antes.preco_para || ""));
  const precoNovoDaFrase = normalizarPrecoReais(frase.match(PRECO)?.[0] || "");
  const precoPedido = edits.preco !== undefined ? normalizarPrecoReais(edits.preco) : "";
  const soDestacar = Boolean(precoPedido && textoTemPreco(fontePrecos, precoPedido));
  const precoNovo = soDestacar ? "" : precoPedido || precoNovoDaFrase;
  const precoOriginal = String(antes.preco_de || precoAntigo || "");
  const precoFinal = String(precoNovo || antes.preco_para || "");
  const trocouPreco = Boolean(
    !soDestacar && precoOriginal && precoFinal && semEspaco(precoOriginal) !== semEspaco(precoFinal),
  );
  const sincronizar = (t) =>
    !soDestacar && precoAntigo && precoNovo && semEspaco(precoAntigo) !== semEspaco(precoNovo)
      ? trocarPreco(t, precoAntigo, precoNovo)
      : t;
  const precoDestaque = precoPedido || (trocouPreco ? precoFinal : String(antes.preco_destaque || ""));

  const nova = { ...atual };
  nova.ajustes_do_cliente = {
    frase: fraseFinal,
    detalhes,
    cores,
    cores_originais: coresOriginais,
    cores_alteradas: coresAlteradas,
    preco_de: trocouPreco ? precoOriginal : "",
    preco_para: trocouPreco ? precoFinal : "",
    preco_destaque: precoDestaque,
  };
  if (typeof nova.intent_summary === "string") nova.intent_summary = sincronizar(nova.intent_summary);
  if (typeof nova.resumo_visual === "string") nova.resumo_visual = sincronizar(nova.resumo_visual);
  if (frase) {
    nova.frase_na_imagem = frase;
    nova.facts_for_image = {
      ...(atual.facts_for_image && typeof atual.facts_for_image === "object" ? atual.facts_for_image : {}),
      frase_na_imagem: frase,
    };
  }
  if (precoDestaque) {
    nova.facts_for_image = {
      ...(nova.facts_for_image && typeof nova.facts_for_image === "object"
        ? nova.facts_for_image
        : atual.facts_for_image && typeof atual.facts_for_image === "object"
          ? atual.facts_for_image
          : {}),
      preco_destaque: precoDestaque,
    };
  }
  nova.arte_brief = {
    ...brief,
    ...(frase ? { texto: frase } : {}),
    tema: sincronizar(typeof brief.tema === "string" ? brief.tema : ""),
    observacoes: sincronizar(detalhes),
    ...(cores.length ? { cores } : {}),
  };
  return nova;
}

const CORES_EM_PORTUGUES = new Map([
  ["preto", "#000000"],
  ["preta", "#000000"],
  ["black", "#000000"],
  ["branco", "#FFFFFF"],
  ["branca", "#FFFFFF"],
  ["white", "#FFFFFF"],
  ["vermelho", "#D32F2F"],
  ["vermelha", "#D32F2F"],
  ["red", "#D32F2F"],
  ["vermelho escuro", "#8E1B1B"],
  ["azul", "#1E6FFF"],
  ["blue", "#1E6FFF"],
  ["azul escuro", "#0A1F44"],
  ["azul marinho", "#0A1F44"],
  ["azul claro", "#9ECBFF"],
  ["verde", "#2E7D32"],
  ["green", "#2E7D32"],
  ["verde escuro", "#1B5E20"],
  ["verde claro", "#A5D6A7"],
  ["amarelo", "#FFC107"],
  ["amarela", "#FFC107"],
  ["yellow", "#FFC107"],
  ["laranja", "#FF8C00"],
  ["orange", "#FF8C00"],
  ["roxo", "#7B1FA2"],
  ["roxa", "#7B1FA2"],
  ["purple", "#7B1FA2"],
  ["rosa", "#E91E63"],
  ["pink", "#E91E63"],
  ["marrom", "#6D4C41"],
  ["brown", "#6D4C41"],
  ["cinza", "#808080"],
  ["gray", "#808080"],
  ["grey", "#808080"],
  ["dourado", "#C9A227"],
  ["dourada", "#C9A227"],
  ["gold", "#C9A227"],
  ["prata", "#C0C0C0"],
  ["silver", "#C0C0C0"],
  ["bege", "#F3E6D0"],
  ["creme", "#F3E6D0"],
]);

const VERBO_REMOVER = /\b(tir[ae]|tirar|remov[ae]|remover|sem)\b/;
const PREENCHE_COR =
  /\b(tir[ae]|tirar|remov[ae]|remover|sem|nao|quero|a|o|as|os|uma|um|cor|cores|tom|de|da|do|das|dos)\b/g;
const CHAVES_COR = [...CORES_EM_PORTUGUES.keys()].sort((a, b) => b.length - a.length);

function semAcento(s) {
  return String(s ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase();
}

function limparPedidoCor(parte) {
  return semAcento(parte)
    .replace(PREENCHE_COR, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function lookupCor(nome) {
  const n = String(nome || "").trim();
  if (!n) return "";
  const hex = /^#?([0-9a-f]{6})$/i.exec(n.replace(/\s/g, ""));
  if (hex) return `#${hex[1].toUpperCase()}`;
  if (CORES_EM_PORTUGUES.has(n)) return CORES_EM_PORTUGUES.get(n);
  const semPlural = n.endsWith("s") && n.length > 4 ? n.slice(0, -1) : "";
  if (semPlural && CORES_EM_PORTUGUES.has(semPlural)) return CORES_EM_PORTUGUES.get(semPlural);
  for (const k of CHAVES_COR) {
    if (n === k) return CORES_EM_PORTUGUES.get(k);
  }
  return "";
}

/**
 * «azul e branco, #FF0000» → cores em #RRGGBB. O que não for entendido volta em `naoEntendidas`.
 * Aceita feminino (branca, preta) e inglês (white, orange).
 * @param {string} texto
 * @returns {{ cores: string[], naoEntendidas: string[] }}
 */
export function interpretarCores(texto) {
  const cores = [];
  const naoEntendidas = [];
  const partes = semAcento(texto)
    .replace(/\s+e\s+/g, ",")
    .split(/[,;/+]+/)
    .map((p) => p.trim())
    .filter(Boolean);
  for (const parte of partes) {
    const limpo = limparPedidoCor(parte);
    const valor = lookupCor(limpo) || lookupCor(parte.replace(/^(cor|tom)\s+/, ""));
    if (!valor) {
      if (limpo) naoEntendidas.push(parte);
    } else if (!cores.includes(valor) && cores.length < 5) {
      cores.push(valor);
    }
  }
  return { cores, naoEntendidas };
}

/**
 * «azul e branco» troca a paleta; «tire a cor branca» / «sem branco» tira da paleta atual.
 * @param {string} texto
 * @returns {{ cores: string[], coresRemover: string[], naoEntendidas: string[] }}
 */
export function interpretarPedidoDeCores(texto) {
  const cores = [];
  const coresRemover = [];
  const naoEntendidas = [];
  const partes = semAcento(texto)
    .replace(/\s+e\s+/g, ",")
    .split(/[,;/+]+/)
    .map((p) => p.trim())
    .filter(Boolean);
  for (const parte of partes) {
    const remove = VERBO_REMOVER.test(parte);
    const { cores: achadas, naoEntendidas: falhas } = interpretarCores(parte);
    const alvo = remove ? coresRemover : cores;
    for (const c of achadas) {
      if (!alvo.includes(c) && alvo.length < 5) alvo.push(c);
    }
    if (falhas.length && !achadas.length && limparPedidoCor(parte)) {
      naoEntendidas.push(...falhas);
    }
  }
  return { cores, coresRemover, naoEntendidas };
}

const CAMPO = /^\s*(texto|frase|detalhes?|cor(?:es)?|pre[cç]os?|valor)\s*[:\-–]\s*(.+?)\s*$/i;

/**
 * Lê ajustes escritos pelo cliente no WhatsApp, um campo por linha:
 *   texto: Sexta da calabresa, grande por R$ 59
 *   preço: R$ 175
 *   cores: azul e branco
 *   detalhes: fundo mais claro
 * Devolve `null` se a mensagem não tiver nenhum desses campos.
 *
 * @param {string} mensagem
 * @returns {{ frase?: string, detalhes?: string, cores?: string[], coresRemover?: string[], coresNaoEntendidas?: string[], preco?: string, precoNaoEntendido?: string } | null}
 */
export function interpretarAjustesDoWhatsapp(mensagem) {
  const linhas = String(mensagem ?? "").split(/\r?\n/);
  /** @type {{ frase?: string, detalhes?: string, cores?: string[], coresRemover?: string[], coresNaoEntendidas?: string[], preco?: string, precoNaoEntendido?: string }} */
  const out = {};
  let achou = false;
  for (const linha of linhas) {
    const m = CAMPO.exec(linha);
    if (!m) continue;
    achou = true;
    const campo = semAcento(m[1]);
    const valor = m[2];
    if (campo === "texto" || campo === "frase") out.frase = valor;
    else if (campo.startsWith("detalhe")) out.detalhes = valor;
    else if (campo.startsWith("prec") || campo === "valor") {
      const preco = normalizarPrecoReais(valor);
      if (preco) out.preco = preco;
      else out.precoNaoEntendido = valor.trim();
    } else {
      const { cores, coresRemover, naoEntendidas } = interpretarPedidoDeCores(valor);
      if (cores.length) out.cores = cores;
      if (coresRemover.length) out.coresRemover = coresRemover;
      if (naoEntendidas.length) out.coresNaoEntendidas = naoEntendidas;
    }
  }
  return achou ? out : null;
}

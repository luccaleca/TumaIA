/**
 * Área de trabalho do acervo: pasta fixa no backend, invisível na UI.
 * `pastaAtualUi` vazio = usuário está na área de trabalho.
 */

/**
 * Nome amigável do produto no acervo (exibição).
 * @param {string | null | undefined} name
 * @param {string | null | undefined} [fallback]
 */
export function nomeExibicaoSemExtensao(name, fallback = "") {
  const raw = String(name ?? "").trim() || String(fallback ?? "").trim();
  if (!raw) return "";
  const withoutExt = raw.replace(/\.(jpe?g|png|webp|gif|avif|bmp|svg|heic|heif|mp4|mov|webm)$/i, "");
  return (withoutExt.trim() || raw).slice(0, 200);
}

/**
 * @param {string} pastaAtualUi
 * @param {string | null | undefined} pastaUploadRaiz
 */
export function isMidiasDesktop(pastaAtualUi, pastaUploadRaiz) {
  if (!pastaAtualUi) return true;
  if (pastaUploadRaiz && pastaAtualUi === pastaUploadRaiz) return true;
  return false;
}

/**
 * @param {string} pastaAtualUi
 * @param {string | null | undefined} pastaUploadRaiz
 */
export function resolveMidiasPastaAtivaId(pastaAtualUi, pastaUploadRaiz) {
  if (isMidiasDesktop(pastaAtualUi, pastaUploadRaiz)) return pastaUploadRaiz || null;
  return pastaAtualUi;
}

/**
 * Normaliza id vindo da API para estado da UI.
 * @param {string} pastaId
 * @param {string | null | undefined} pastaUploadRaiz
 */
export function midiasPastaIdToUi(pastaId, pastaUploadRaiz) {
  if (!pastaId) return "";
  if (pastaUploadRaiz && pastaId === pastaUploadRaiz) return "";
  return pastaId;
}

/**
 * DELETE de pasta com conteúdo exige recursive no backend.
 * @param {string} idEmpresa
 * @param {string} idPasta
 */
export function midiasDeletePastaPath(idEmpresa, idPasta) {
  return `/empresas/${encodeURIComponent(idEmpresa)}/pastas/${encodeURIComponent(idPasta)}?recursive=true`;
}

/**
 * @param {Array<{ id_pasta: string, id_pasta_pai?: string | null, nome?: string }>} pastas
 * @param {string} pastaAtualUi
 * @param {string | null | undefined} pastaUploadRaiz
 */
export function buildMidiasBreadcrumbs(pastas, pastaAtualUi, pastaUploadRaiz) {
  if (isMidiasDesktop(pastaAtualUi, pastaUploadRaiz) || !pastas.length) return [];
  const map = new Map(pastas.map((p) => [p.id_pasta, p]));
  const out = [];
  let current = map.get(pastaAtualUi) || null;
  while (current && current.id_pasta !== pastaUploadRaiz) {
    out.unshift(current);
    const paiId = current.id_pasta_pai;
    if (!paiId || paiId === pastaUploadRaiz) break;
    current = map.get(paiId) || null;
  }
  return out;
}

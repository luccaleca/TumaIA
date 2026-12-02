/**
 * Gerações de imagem em voo por conversa — sobrevive à troca de rota no painel.
 * @typedef {{ promise: Promise<unknown>, startedAt: number }} PendingImageGen
 */

/** @type {Map<string, PendingImageGen>} */
const pendingByConversa = new Map();

/**
 * @param {string} conversaId
 * @param {Promise<unknown>} promise
 */
export function trackPendingImageGen(conversaId, promise) {
  const id = String(conversaId || "").trim();
  if (!id || !promise || typeof promise.then !== "function") return promise;
  const entry = { promise, startedAt: Date.now() };
  pendingByConversa.set(id, entry);
  promise.finally(() => {
    setTimeout(() => {
      const cur = pendingByConversa.get(id);
      if (cur && cur.promise === promise) pendingByConversa.delete(id);
    }, 2500);
  });
  return promise;
}

/**
 * @param {string} conversaId
 * @returns {PendingImageGen | null}
 */
export function getPendingImageGen(conversaId) {
  const id = String(conversaId || "").trim();
  if (!id) return null;
  return pendingByConversa.get(id) || null;
}

/**
 * @param {string} conversaId
 */
export function clearPendingImageGen(conversaId) {
  const id = String(conversaId || "").trim();
  if (id) pendingByConversa.delete(id);
}

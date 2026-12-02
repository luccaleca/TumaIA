import { normalizePlanoId, planoById } from "./planosCatalog";

const STORAGE_KEY = "tuma_plano_simulado";

/**
 * Guarda o plano aceito na simulação quando ainda não há empresa
 * (assinatura real fica em assinatura_empresa).
 */
export function savePlanoSimuladoLocal(planoId) {
  const id = normalizePlanoId(planoId);
  if (!id || typeof window === "undefined") return;
  try {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        plano_id: id,
        nome: planoById(id)?.nome || id,
        aceito_em: new Date().toISOString(),
      }),
    );
  } catch {
    /* ignore */
  }
}

export function loadPlanoSimuladoLocal() {
  if (typeof window === "undefined") return null;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    const id = normalizePlanoId(parsed?.plano_id);
    if (!id) return null;
    return {
      plano_id: id,
      nome: String(parsed?.nome || planoById(id)?.nome || id),
      aceito_em: parsed?.aceito_em || null,
      origem: "local",
    };
  } catch {
    return null;
  }
}

export function clearPlanoSimuladoLocal() {
  if (typeof window === "undefined") return;
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    /* ignore */
  }
}

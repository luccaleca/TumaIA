/**
 * Detecta link de post/reel (não é perfil).
 * @param {unknown} raw
 */
export function isInstagramPostOrReelUrl(raw) {
  const s = String(raw ?? "").trim();
  if (!s) return false;
  try {
    const withProto = /^https?:\/\//i.test(s) ? s : `https://${s.replace(/^\/\//, "")}`;
    const u = new URL(withProto);
    const host = u.hostname.replace(/^www\./i, "").toLowerCase();
    if (host !== "instagram.com" && host !== "instagr.am") return false;
    const parts = u.pathname.split("/").filter(Boolean);
    if (!parts.length) return false;
    const head = parts[0].toLowerCase();
    return head === "p" || head === "reel" || head === "reels" || head === "tv";
  } catch {
    return false;
  }
}

/**
 * Normaliza URL ou @handle do Instagram para username limpo.
 * @param {unknown} raw
 * @returns {string}
 */
export function normalizeInstagramUsername(raw) {
  let s = String(raw ?? "").trim();
  if (!s) return "";

  s = s.replace(/\s+/g, "");
  if (s.startsWith("@")) s = s.slice(1);

  try {
    if (/^https?:\/\//i.test(s) || /^instagram\.com\//i.test(s) || /^www\./i.test(s)) {
      const withProto = /^https?:\/\//i.test(s) ? s : `https://${s.replace(/^\/\//, "")}`;
      const u = new URL(withProto);
      const host = u.hostname.replace(/^www\./i, "").toLowerCase();
      if (host === "instagram.com" || host === "instagr.am") {
        const parts = u.pathname.split("/").filter(Boolean);
        const skip = new Set([
          "p",
          "reel",
          "reels",
          "stories",
          "tv",
          "explore",
          "accounts",
          "direct",
          "about",
        ]);
        if (parts.length && !skip.has(parts[0].toLowerCase())) {
          s = parts[0];
        } else {
          return "";
        }
      }
    }
  } catch {
    /* mantém s */
  }

  s = s.split(/[/?#]/)[0] || "";
  s = s.replace(/^@/, "").trim().toLowerCase();
  if (!/^[a-z0-9._]{1,30}$/i.test(s)) return "";
  return s;
}

/**
 * @param {unknown} raw
 * @returns {{ ok: true, username: string } | { ok: false, error: string }}
 */
export function parseInstagramPerfilInput(raw) {
  const text = String(raw ?? "").trim();
  if (!text) {
    return { ok: false, error: "Informe um @ ou link do perfil do Instagram." };
  }
  if (isInstagramPostOrReelUrl(text)) {
    return {
      ok: false,
      error:
        "Esse link é de um post ou reel. Cole o link do perfil (ex.: instagram.com/marca) ou o @usuario.",
    };
  }
  const username = normalizeInstagramUsername(text);
  if (!username) {
    return {
      ok: false,
      error: "Informe um @ ou link válido do Instagram (ex.: @marca ou instagram.com/marca).",
    };
  }
  return { ok: true, username };
}

/**
 * Compara handle da empresa com username pedido.
 * @param {unknown} empresaInstagram
 * @param {string} username
 */
export function empresaInstagramMatchesUsername(empresaInstagram, username) {
  const a = normalizeInstagramUsername(empresaInstagram);
  const b = normalizeInstagramUsername(username);
  return Boolean(a && b && a === b);
}

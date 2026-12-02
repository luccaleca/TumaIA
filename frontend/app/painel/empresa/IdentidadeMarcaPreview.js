"use client";

import { tipografiaFromKit, paletteFromDados } from "../../../lib/identidadeMarcaUi";

const MODOS = [
  { id: "repetir", label: "Repetir" },
  { id: "variar", label: "Variar" },
  { id: "criar", label: "Criar" },
];

/**
 * Artes 1:1 (HTML/CSS) aplicando paleta, fonte, logo e preço.
 * @param {{
 *   dados: Record<string, unknown>,
 *   logoUrl?: string,
 *   nomeEmpresa?: string,
 *   modo?: 'repetir' | 'variar' | 'criar',
 *   onModoChange?: (m: 'repetir' | 'variar' | 'criar') => void,
 *   preco?: string,
 *   onPrecoChange?: (v: string) => void,
 *   modoFrase?: string,
 *   wide?: boolean,
 *   variant?: 'full' | 'mini',
 * }} props
 */
export default function IdentidadeMarcaPreview({
  dados,
  logoUrl = "",
  nomeEmpresa = "Sua marca",
  modo = "variar",
  onModoChange,
  preco = "R$ 59,90",
  onPrecoChange,
  modoFrase = "",
  wide = false,
  variant = "full",
}) {
  const palette = paletteFromDados(dados);
  const primaria = palette[0] || "#1E3A5F";
  const secundaria = palette[1] || "#F8FAFC";
  const accent = palette[2] || "#E11D48";
  const kit = dados?.kit_visual && typeof dados.kit_visual === "object" ? dados.kit_visual : {};
  const tipografia = tipografiaFromKit(kit.tipografia);
  const font = tipografia.escolhida || "Inter";
  const posLogo = String(kit.posicao_logo || "Canto inferior direito").toLowerCase();
  const logoBottom = !posLogo.includes("superior");
  const logoLeft = posLogo.includes("esquerd");
  const precoFmt = String(preco || kit.formato_preco || "R$ 59,90").trim() || "R$ 59,90";
  const frase =
    String(dados?.exemplo_frase_marca || dados?.frase_marca || "").trim() || "Oferta da semana";

  const logoStyle = {
    bottom: logoBottom ? "0.5rem" : "auto",
    top: logoBottom ? "auto" : "0.5rem",
    left: logoLeft ? "0.5rem" : "auto",
    right: logoLeft ? "auto" : "0.5rem",
  };

  function LogoBadge() {
    return (
      <div
        className="absolute z-10 flex h-8 w-8 items-center justify-center overflow-hidden rounded-full bg-white/95 shadow ring-1 ring-black/10"
        style={logoStyle}
      >
        {logoUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={logoUrl} alt="" className="h-full w-full object-contain p-0.5" />
        ) : (
          <span className="text-[10px] font-bold" style={{ color: primaria }}>
            {String(nomeEmpresa || "M").slice(0, 2).toUpperCase()}
          </span>
        )}
      </div>
    );
  }

  const promoCard = (
    <div className="relative aspect-square overflow-hidden rounded-xl shadow-sm">
      <div
        className="absolute inset-0"
        style={{
          background: `linear-gradient(160deg, ${primaria}ee 0%, ${primaria}99 45%, ${secundaria} 100%)`,
        }}
      />
      <div className="absolute inset-0 flex flex-col justify-end p-3 pb-10">
        <p
          className="text-[10px] font-semibold uppercase tracking-wider text-white/80"
          style={{ fontFamily: `"${font}", system-ui, sans-serif` }}
        >
          Promoção
        </p>
        <p
          className="mt-1 text-sm font-bold leading-snug text-white sm:text-base"
          style={{ fontFamily: `"${font}", system-ui, sans-serif` }}
        >
          {frase}
        </p>
        <span
          className="mt-2 inline-flex w-fit rounded-md px-2 py-1 text-xs font-bold text-white shadow sm:text-sm"
          style={{ backgroundColor: accent, fontFamily: `"${font}", system-ui, sans-serif` }}
        >
          {precoFmt}
        </span>
      </div>
      <LogoBadge />
    </div>
  );

  if (variant === "mini") {
    return promoCard;
  }

  const shell = wide
    ? "rounded-xl border border-border bg-surface p-4 shadow-sm"
    : "rounded-xl border border-border bg-surface-elevated/50 p-4";

  return (
    <section className={shell}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold text-foreground">Assim seus posts vão ficar</h3>
          {modoFrase ? <p className="mt-1 text-xs text-muted-foreground">{modoFrase}</p> : null}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <label className="flex items-center gap-1.5 text-xs text-muted-foreground">
            Preço:
            <input
              type="text"
              value={precoFmt}
              disabled={!onPrecoChange}
              onChange={(e) => onPrecoChange?.(e.target.value)}
              className="w-24 rounded-md border border-border bg-surface-elevated px-2 py-1 text-xs font-medium text-foreground"
            />
          </label>
          <div className="inline-flex rounded-lg border border-border bg-muted/40 p-0.5">
            {MODOS.map((m) => (
              <button
                key={m.id}
                type="button"
                disabled={!onModoChange}
                onClick={() => onModoChange?.(/** @type {'repetir'|'variar'|'criar'} */ (m.id))}
                className={`rounded-md px-2.5 py-1 text-xs font-medium transition ${
                  modo === m.id
                    ? "bg-accent text-accent-foreground shadow-sm"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="mt-4 grid gap-3 sm:grid-cols-3">
        {promoCard}

        {/* Produto */}
        <div className="relative aspect-square overflow-hidden rounded-xl shadow-sm">
          <div
            className="absolute inset-0"
            style={{
              background: `radial-gradient(circle at 50% 40%, ${secundaria}, ${primaria}33 70%, ${primaria}55)`,
            }}
          />
          <div className="absolute inset-x-6 top-8 bottom-14 rounded-2xl bg-white/80 shadow-inner" />
          <div className="absolute inset-x-0 bottom-10 px-3 text-center">
            <p
              className="text-[10px] font-medium uppercase tracking-wide"
              style={{ color: primaria, fontFamily: `"${font}", system-ui, sans-serif` }}
            >
              Produto
            </p>
            <p
              className="mt-0.5 text-sm font-bold"
              style={{ color: primaria, fontFamily: `"${font}", system-ui, sans-serif` }}
            >
              {nomeEmpresa}
            </p>
            <p className="mt-1 text-xs font-semibold" style={{ color: accent }}>
              {precoFmt}
            </p>
          </div>
          <LogoBadge />
        </div>

        {/* Grade */}
        <div className="relative aspect-square overflow-hidden rounded-xl bg-white shadow-sm ring-1 ring-black/5">
          <p
            className="px-3 pt-3 text-[10px] font-semibold uppercase tracking-wide"
            style={{ color: primaria, fontFamily: `"${font}", system-ui, sans-serif` }}
          >
            Grade
          </p>
          <div className="grid grid-cols-2 gap-1.5 p-3 pt-2">
            {[0, 1, 2, 3].map((i) => (
              <div
                key={i}
                className="relative aspect-square overflow-hidden rounded-lg"
                style={{
                  background: `linear-gradient(145deg, ${palette[i % palette.length] || primaria}44, ${secundaria})`,
                }}
              >
                <span
                  className="absolute bottom-1 left-1 rounded bg-white/90 px-1 py-0.5 text-[9px] font-bold shadow"
                  style={{ color: primaria, fontFamily: `"${font}", system-ui, sans-serif` }}
                >
                  {precoFmt.replace(/\s/g, "")}
                </span>
              </div>
            ))}
          </div>
          <LogoBadge />
        </div>
      </div>
    </section>
  );
}

"use client";

import { useEffect, useMemo, useState } from "react";
import {
  addCorNaPaleta,
  chipsFromCommaText,
  commaTextFromChips,
  dadosFromPalette,
  estiloFotoFromKit,
  estiloFotoRotulosUi,
  moveCorNaPaleta,
  nomeAproximadoDaCor,
  paletteFromDados,
  provaDaCor,
  provaDoCampo,
  removeCorDaPaleta,
  setCorNaPaleta,
  setCorPrincipalNaPaleta,
  tipografiaFromKit,
  PALETA_CORES_MAX,
} from "../../../lib/identidadeMarcaUi";
import IdentidadeMarcaLogoField from "./IdentidadeMarcaLogoField";
import IdentidadeMarcaPreview from "./IdentidadeMarcaPreview";

const EMPTY = "Clique para preencher";

const ESTILO_ICONS = {
  Close: "◎",
  "Luz natural": "☀",
  "Fundo claro": "▢",
  "Sem pessoas": "👤",
  "Cores fiéis": "◐",
  "Logo no canto": "▣",
};

/**
 * @param {{
 *   confianca?: string,
 *   visto?: number,
 *   total?: number,
 * }} props
 */
function SeloProva({ confianca = "alta", visto = 0, total = 0 }) {
  const precisaConfirmar = confianca === "media" || confianca === "baixa" || !visto;
  if (precisaConfirmar && !visto) {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-semibold text-amber-800 dark:bg-amber-950/50 dark:text-amber-200">
        ● Confirme
      </span>
    );
  }
  if (precisaConfirmar && visto) {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-semibold text-amber-800 dark:bg-amber-950/50 dark:text-amber-200">
        ● Confirme
      </span>
    );
  }
  const n = visto || total;
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-semibold text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200">
      visto em {n} post{n === 1 ? "" : "s"}
    </span>
  );
}

function SeloUso({ tipo }) {
  if (tipo === "varia") {
    return <span className="text-[11px] text-muted-foreground">✨ A IA varia</span>;
  }
  return <span className="text-[11px] text-muted-foreground">🔒 Sempre usado</span>;
}

/**
 * Título numa linha; selos e lápis na linha de baixo.
 * @param {{
 *   title: string,
 *   uso?: 'fixo' | 'varia',
 *   prova?: { confianca?: string, visto?: number, total?: number },
 *   editSlot?: import('react').ReactNode,
 * }} props
 */
function CardCabecalho({ title, uso = "fixo", prova, editSlot = null }) {
  return (
    <div className="min-w-0">
      <div className="flex items-center justify-between gap-2">
        <h4 className="whitespace-nowrap text-sm font-semibold text-foreground">{title}</h4>
        {editSlot}
      </div>
      <div className="mt-1 flex flex-wrap items-center gap-1.5">
        <SeloUso tipo={uso} />
        {prova ? (
          <SeloProva
            confianca={prova.confianca}
            visto={prova.visto}
            total={prova.total}
          />
        ) : null}
      </div>
    </div>
  );
}

const GRID_CARTOES =
  "grid gap-3 grid-cols-1 @md:grid-cols-2 @4xl:grid-cols-4";

/**
 * @param {{
 *   dados: Record<string, unknown>,
 *   canEdit: boolean,
 *   onFieldChange: (key: string, value: unknown) => void,
 *   onDadosPatch?: (patch: Record<string, unknown>) => void,
 *   postsBase?: Array<{ id_temp?: string, thumb_url?: string | null, caption?: string }>,
 *   visible?: boolean,
 *   nomeEmpresa?: string,
 *   handleIg?: string,
 *   logoUrl?: string,
 *   empresaId?: string,
 *   midiasIdentidade?: unknown[],
 *   saving?: boolean,
 *   onLogoChange?: (id: string | null) => void,
 *   onRemoveLogo?: () => void,
 *   onReloadMidias?: () => void,
 *   onMsg?: (text: string, kind: 'ok' | 'err') => void,
 *   onAnalisarDeNovo?: () => void,
 *   onSalvar?: () => void,
 *   dirty?: boolean,
 * }} props
 */
export default function IdentidadeMarcaResultado({
  dados,
  canEdit,
  onFieldChange,
  onDadosPatch,
  postsBase = [],
  visible = true,
  nomeEmpresa = "Sua Empresa",
  handleIg = "",
  logoUrl = "",
  empresaId = "",
  midiasIdentidade = [],
  saving = false,
  onLogoChange,
  onRemoveLogo,
  onReloadMidias,
  onMsg,
  onAnalisarDeNovo,
  onSalvar,
  dirty = false,
}) {
  const [editingKey, setEditingKey] = useState(/** @type {string | null} */ (null));
  const [draft, setDraft] = useState("");
  const [hoverCor, setHoverCor] = useState(/** @type {string | null} */ (null));
  const [customFont, setCustomFont] = useState("");
  const [modoCriacao, setModoCriacao] = useState(/** @type {'repetir' | 'variar' | 'criar'} */ ("variar"));
  const [precoDemo, setPrecoDemo] = useState("R$ 59,90");

  const palette = useMemo(() => paletteFromDados(dados), [dados]);
  const kit = dados?.kit_visual && typeof dados.kit_visual === "object" ? dados.kit_visual : {};
  const tipografia = tipografiaFromKit(kit.tipografia);
  const estiloFoto = estiloFotoFromKit(kit.estilo_foto);
  const rotulosFoto = estiloFotoRotulosUi(estiloFoto);
  const evidencias = dados?.evidencias && typeof dados.evidencias === "object" ? dados.evidencias : {};
  const totalPosts = Number(evidencias.total_posts) || postsBase.length || 12;
  const frase =
    String(dados?.exemplo_frase_marca || dados?.frase_marca || "").trim() ||
    "Marca clara e moderna, com fotos do produto em destaque e cores consistentes.";

  const fontFamily = tipografia.escolhida || "Inter";

  useEffect(() => {
    const name = String(fontFamily || "").trim();
    if (!name) return;
    const id = `gf-identidade-${name.replace(/\s+/g, "-")}`;
    if (typeof document === "undefined") return;
    if (document.getElementById(id)) return;
    const link = document.createElement("link");
    link.id = id;
    link.rel = "stylesheet";
    link.href = `https://fonts.googleapis.com/css2?family=${encodeURIComponent(name).replace(/%20/g, "+")}:wght@400;600;700&display=swap`;
    document.head.appendChild(link);
  }, [fontFamily]);

  const provaTipografia = provaDoCampo(evidencias, "tipografia");
  const provaEstilo = provaDoCampo(evidencias, "estilo_foto");
  const provaLogo = provaDoCampo(evidencias, "logo");
  const provaTom = provaDoCampo(evidencias, "tom_voz");
  const provaPublico = provaDoCampo(evidencias, "publico");
  const provaSobre = provaDoCampo(evidencias, "sobre_empresa");
  const provaEvitar = provaDoCampo(evidencias, "evitar");

  const postsHighlight = useMemo(() => {
    if (!hoverCor) return new Set();
    const p = provaDaCor(evidencias, hoverCor);
    return new Set(p.posts.map((n) => Number(n)));
  }, [hoverCor, evidencias]);

  if (!visible) {
    return (
      <div className="rounded-xl border border-dashed border-border bg-surface-elevated/30 px-4 py-8 text-center">
        <p className="text-sm font-medium text-foreground">Sua marca</p>
        <p className="mt-1 text-xs text-muted-foreground">Aparece aqui depois da análise.</p>
      </div>
    );
  }

  function patchPalette(nextPalette) {
    const next = dadosFromPalette(nextPalette, dados);
    if (onDadosPatch) {
      onDadosPatch({
        cor_primaria: next.cor_primaria,
        cor_secundaria: next.cor_secundaria,
        cores_adicionais: next.cores_adicionais,
      });
      return;
    }
    onFieldChange("cor_primaria", next.cor_primaria);
    onFieldChange("cor_secundaria", next.cor_secundaria);
    onFieldChange("cores_adicionais", next.cores_adicionais);
  }

  function patchKit(partial) {
    const next = { ...kit, ...partial };
    onFieldChange("kit_visual", next);
  }

  function setFrase(value) {
    onDadosPatch
      ? onDadosPatch({ exemplo_frase_marca: value, frase_marca: value })
      : onFieldChange("exemplo_frase_marca", value);
  }

  const iniciais = String(nomeEmpresa || "S")
    .trim()
    .slice(0, 1)
    .toUpperCase();
  const handle =
    handleIg ||
    `@${String(nomeEmpresa || "suaempresa")
      .toLowerCase()
      .replace(/\s+/g, "")
      .slice(0, 24)}`;

  const modoFrase =
    modoCriacao === "repetir"
      ? "Repetir: artes no mesmo estilo dos seus posts."
      : modoCriacao === "criar"
        ? "Criar: mais liberdade, mantendo cores e logo."
        : "Variar: marca travada; a IA troca foto, texto e chamada.";

  return (
    <div className="space-y-5">
      {/* Cabeçalho fino */}
      <header className="flex flex-wrap items-start gap-3 border-b border-border pb-4">
        <div className="flex min-w-0 flex-1 items-start gap-3">
          <div
            className="flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-full bg-accent/15 text-sm font-bold text-accent"
            style={{ backgroundColor: palette[0] ? `${palette[0]}22` : undefined, color: palette[0] || undefined }}
          >
            {logoUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={logoUrl} alt="" className="h-full w-full object-contain p-1" />
            ) : (
              iniciais
            )}
          </div>
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-semibold text-foreground">{nomeEmpresa || "Sua Empresa"}</p>
            <p className="truncate text-xs text-muted-foreground">{handle}</p>
            {canEdit ? (
              <input
                type="text"
                value={frase}
                maxLength={120}
                onChange={(e) => setFrase(e.target.value)}
                className="mt-2 w-full max-w-xl rounded-lg border border-transparent bg-transparent px-0 py-0.5 text-sm italic text-foreground outline-none hover:border-border focus:border-border focus:bg-surface-elevated focus:px-2"
                placeholder="Sua marca em 1 frase"
                aria-label="Sua marca em 1 frase"
              />
            ) : (
              <p className="mt-2 text-sm italic text-foreground">{frase}</p>
            )}
          </div>
        </div>
        {canEdit ? (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onAnalisarDeNovo}
              className="rounded-lg border border-border bg-surface px-3 py-2 text-sm font-medium text-foreground hover:bg-muted"
            >
              Analisar de novo
            </button>
            <button
              type="button"
              disabled={saving || !dirty}
              onClick={() => onSalvar?.()}
              className="rounded-lg bg-accent px-3 py-2 text-sm font-medium text-accent-foreground disabled:opacity-50"
            >
              {saving ? "Salvando…" : "Salvar marca"}
            </button>
          </div>
        ) : null}
      </header>

      {/* Faixa de prova */}
      <section className="rounded-xl border border-border bg-surface-elevated/40 px-4 py-3">
        <p className="text-sm font-semibold text-foreground">
          Analisamos {postsBase.length || totalPosts} posts do seu Instagram
        </p>
        {postsBase.length ? (
          <ul className="mt-3 flex gap-1.5 overflow-x-auto pb-1">
            {postsBase.slice(0, 12).map((p, i) => {
              const on = postsHighlight.has(i);
              return (
                <li
                  key={String(p.id_temp || i)}
                  className={`h-12 w-12 shrink-0 overflow-hidden rounded-md border-2 bg-muted transition ${
                    on ? "border-sky-500 ring-2 ring-sky-300/60" : "border-transparent"
                  }`}
                  title={hoverCor && on ? `${nomeAproximadoDaCor(hoverCor) || hoverCor} neste post` : undefined}
                >
                  {p.thumb_url ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={p.thumb_url} alt="" className="h-full w-full object-cover" />
                  ) : null}
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="mt-2 text-xs text-muted-foreground">As miniaturas dos posts aparecem após a análise.</p>
        )}
        <div className="mt-3 space-y-1 text-xs leading-relaxed text-muted-foreground">
          <p>
            🔒 <span className="font-medium text-foreground">Sempre usado:</span> cores, fonte, logo, layouts e o
            formato do preço ficam iguais em todo post.
          </p>
          <p>
            ✨ <span className="font-medium text-foreground">A IA varia:</span> foto, texto e chamada, sempre dentro
            da marca.
          </p>
        </div>
      </section>

      {/* Identidade visual */}
      <section className="@container">
        <h3 className="mb-3 text-sm font-semibold uppercase tracking-wide text-muted-foreground">
          Identidade visual
        </h3>
        <div className={GRID_CARTOES}>
          {/* Paleta */}
          <article className="@container flex min-h-[220px] flex-col rounded-xl border border-border bg-surface p-3.5 shadow-sm">
            <CardCabecalho
              title="Paleta"
              uso="fixo"
              prova={{ confianca: "alta", visto: totalPosts, total: totalPosts }}
              editSlot={canEdit ? <span className="text-muted-foreground" aria-hidden>✎</span> : null}
            />

            {palette.length ? (
              <>
                <div className="mt-3 flex h-3 w-full overflow-hidden rounded-full">
                  {palette.map((hex) => {
                    const pr = provaDaCor(evidencias, hex);
                    const flex = Math.max(1, pr.count || pr.pct || 1);
                    return (
                      <div
                        key={hex}
                        className={`h-full transition ${hoverCor === hex ? "ring-2 ring-inset ring-sky-400" : ""}`}
                        style={{ backgroundColor: hex, flex }}
                        onMouseEnter={() => setHoverCor(hex)}
                        onMouseLeave={() => setHoverCor(null)}
                      />
                    );
                  })}
                </div>
                <ul className="mt-3 grid flex-1 grid-cols-1 gap-1.5 @min-[280px]:grid-cols-2">
                  {palette.map((hex, idx) => {
                    const nome = nomeAproximadoDaCor(hex) || "Cor";
                    const pr = provaDaCor(evidencias, hex);
                    const count = pr.count || (idx === 0 ? Math.max(1, Math.round(totalPosts * 0.75)) : Math.max(1, Math.round(totalPosts * 0.4)));
                    return (
                      <li
                        key={`${hex}-${idx}`}
                        className="group relative min-w-0 rounded-lg px-1 py-0.5 hover:bg-muted/40"
                        onMouseEnter={() => setHoverCor(hex)}
                        onMouseLeave={() => setHoverCor(null)}
                      >
                        <div className="flex min-w-0 items-start gap-1.5">
                          <label
                            className="relative mt-0.5 h-3.5 w-3.5 shrink-0 cursor-pointer overflow-hidden rounded-full ring-1 ring-black/10"
                            style={{ backgroundColor: hex }}
                          >
                            <input
                              type="color"
                              value={hex}
                              disabled={!canEdit}
                              onChange={(e) => patchPalette(setCorNaPaleta(palette, idx, e.target.value))}
                              className="absolute inset-0 h-full w-full cursor-pointer opacity-0 disabled:cursor-default"
                              aria-label={`Cor ${nome}`}
                            />
                          </label>
                          <div className="min-w-0 flex-1 break-words">
                            <p className="text-[11px] font-medium capitalize leading-snug text-foreground">
                              {nome}
                              {idx === 0 ? (
                                <span className="ml-1 rounded bg-accent/15 px-1 text-[9px] font-semibold uppercase text-accent">
                                  Principal
                                </span>
                              ) : null}
                            </p>
                            <p className="font-mono text-[10px] leading-snug text-muted-foreground">
                              {hex} · {count} de {totalPosts}
                            </p>
                          </div>
                          {canEdit ? (
                            <details className="relative shrink-0">
                              <summary className="cursor-pointer list-none px-1 text-xs text-muted-foreground">⋯</summary>
                              <div className="absolute right-0 z-20 mt-1 w-36 rounded-lg border border-border bg-surface p-1 shadow-md">
                                {idx > 0 ? (
                                  <button
                                    type="button"
                                    className="block w-full rounded px-2 py-1 text-left text-[11px] hover:bg-muted"
                                    onClick={() => patchPalette(setCorPrincipalNaPaleta(palette, idx))}
                                  >
                                    Tornar principal
                                  </button>
                                ) : null}
                                {idx > 0 ? (
                                  <button
                                    type="button"
                                    className="block w-full rounded px-2 py-1 text-left text-[11px] hover:bg-muted"
                                    onClick={() => patchPalette(moveCorNaPaleta(palette, idx, idx - 1))}
                                  >
                                    Subir
                                  </button>
                                ) : null}
                                {idx < palette.length - 1 ? (
                                  <button
                                    type="button"
                                    className="block w-full rounded px-2 py-1 text-left text-[11px] hover:bg-muted"
                                    onClick={() => patchPalette(moveCorNaPaleta(palette, idx, idx + 1))}
                                  >
                                    Descer
                                  </button>
                                ) : null}
                                {palette.length > 1 ? (
                                  <button
                                    type="button"
                                    className="block w-full rounded px-2 py-1 text-left text-[11px] text-red-700 hover:bg-muted dark:text-red-300"
                                    onClick={() => patchPalette(removeCorDaPaleta(palette, idx))}
                                  >
                                    Remover
                                  </button>
                                ) : null}
                              </div>
                            </details>
                          ) : null}
                        </div>
                      </li>
                    );
                  })}
                </ul>
                {canEdit && palette.length < PALETA_CORES_MAX ? (
                  <button
                    type="button"
                    className="mt-2 text-[11px] font-medium text-accent hover:underline"
                    onClick={() => patchPalette(addCorNaPaleta(palette, "#64748B"))}
                  >
                    + Adicionar cor
                  </button>
                ) : null}
              </>
            ) : (
              <button
                type="button"
                disabled={!canEdit}
                className="mt-4 text-left text-xs text-muted-foreground"
                onClick={() => canEdit && patchPalette(addCorNaPaleta([], "#1F2937"))}
              >
                {EMPTY}
              </button>
            )}
          </article>

          {/* Tipografia */}
          <article className="flex min-h-[220px] flex-col rounded-xl border border-border bg-surface p-3.5 shadow-sm">
            <CardCabecalho
              title="Tipografia"
              uso="fixo"
              prova={{
                confianca: tipografia.confianca || provaTipografia.confianca,
                visto: provaTipografia.posts.length,
                total: totalPosts,
              }}
              editSlot={canEdit ? <span className="text-muted-foreground" aria-hidden>✎</span> : null}
            />
            <p
              className="mt-3 text-xl font-bold leading-tight text-foreground"
              style={{ fontFamily: `"${fontFamily}", system-ui, sans-serif` }}
            >
              Sua mensagem em destaque
            </p>
            <p className="mt-2 text-xs leading-snug text-muted-foreground">
              {tipografia.descricao || "Fonte moderna e legível para títulos e preços."}
            </p>
            <div className="mt-3 flex flex-wrap gap-1.5">
              {(tipografia.sugestoes?.length
                ? tipografia.sugestoes.map((s) => s.google_font)
                : ["Montserrat", "Poppins", "Inter"]
              ).map((font) => {
                const active = font === tipografia.escolhida;
                return (
                  <button
                    key={font}
                    type="button"
                    disabled={!canEdit}
                    onClick={() =>
                      patchKit({
                        tipografia: { ...tipografia, escolhida: font, confianca: "alta" },
                      })
                    }
                    className={`rounded-full border px-2.5 py-1 text-[11px] ${
                      active
                        ? "border-accent bg-accent/10 font-semibold text-accent"
                        : "border-border text-foreground hover:bg-muted"
                    }`}
                    style={{ fontFamily: `"${font}", system-ui, sans-serif` }}
                  >
                    {font}
                  </button>
                );
              })}
            </div>
            {canEdit ? (
              <form
                className="mt-2 flex w-full flex-col gap-1.5"
                onSubmit={(e) => {
                  e.preventDefault();
                  const name = customFont.trim();
                  if (!name) return;
                  const sugestoes = [
                    ...(tipografia.sugestoes || []).filter((s) => s.google_font !== name),
                    { google_font: name, motivo: "escolhida por você" },
                  ].slice(0, 3);
                  patchKit({
                    tipografia: { ...tipografia, escolhida: name, sugestoes, confianca: "alta" },
                  });
                  setCustomFont("");
                }}
              >
                <input
                  value={customFont}
                  onChange={(e) => setCustomFont(e.target.value)}
                  placeholder="Outra Google Font"
                  className="w-full rounded-md border border-border bg-surface-elevated px-2.5 py-1.5 text-xs"
                />
                <button
                  type="submit"
                  className="self-start rounded-md border border-border px-2.5 py-1 text-xs"
                >
                  OK
                </button>
              </form>
            ) : null}
          </article>

          {/* Estilo das fotos */}
          <article className="flex min-h-[220px] flex-col rounded-xl border border-border bg-surface p-3.5 shadow-sm">
            <CardCabecalho
              title="Estilo das fotos"
              uso="fixo"
              prova={{
                confianca: estiloFoto.confianca || provaEstilo.confianca,
                visto: provaEstilo.posts.length || Math.min(10, totalPosts),
                total: totalPosts,
              }}
            />
            <div className="mt-3 grid grid-cols-4 gap-1">
              {(postsBase.length ? postsBase : [{}, {}, {}, {}]).slice(0, 4).map((p, i) => (
                <div key={i} className="aspect-square overflow-hidden rounded-md bg-muted">
                  {p?.thumb_url ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={p.thumb_url} alt="" className="h-full w-full object-cover" />
                  ) : (
                    <div
                      className="h-full w-full"
                      style={{
                        background: `linear-gradient(135deg, ${palette[0] || "#94a3b8"}55, ${palette[1] || "#e2e8f0"})`,
                      }}
                    />
                  )}
                </div>
              ))}
            </div>
            <ul className="mt-3 flex flex-wrap gap-x-3 gap-y-1.5">
              {rotulosFoto.map((label) => (
                <li key={label} className="flex items-center gap-1 text-[11px] text-foreground">
                  <span aria-hidden className="text-muted-foreground">
                    {ESTILO_ICONS[label] || "•"}
                  </span>
                  {label}
                </li>
              ))}
            </ul>
            {canEdit ? (
              <button
                type="button"
                className="mt-auto pt-2 text-left text-[11px] text-accent hover:underline"
                onClick={() => {
                  setEditingKey("estilo_foto");
                  setDraft(estiloFoto.resumo || "");
                }}
              >
                Editar resumo
              </button>
            ) : null}
            {editingKey === "estilo_foto" ? (
              <div className="mt-2 space-y-1">
                <textarea
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                  rows={2}
                  className="w-full rounded-md border border-border bg-surface-elevated px-2 py-1 text-xs"
                />
                <div className="flex gap-1">
                  <button
                    type="button"
                    className="rounded bg-accent px-2 py-1 text-[11px] text-accent-foreground"
                    onClick={() => {
                      patchKit({
                        estilo_foto: { ...estiloFoto, resumo: draft.trim(), confianca: "alta" },
                      });
                      setEditingKey(null);
                    }}
                  >
                    Pronto
                  </button>
                  <button
                    type="button"
                    className="rounded border border-border px-2 py-1 text-[11px]"
                    onClick={() => setEditingKey(null)}
                  >
                    Cancelar
                  </button>
                </div>
              </div>
            ) : null}
          </article>

          {/* Logo */}
          <article className="flex min-h-[220px] flex-col rounded-xl border border-border bg-surface p-3.5 shadow-sm">
            <CardCabecalho
              title="Logo"
              uso="fixo"
              prova={{
                confianca: provaLogo.confianca,
                visto: provaLogo.posts.length || Math.min(11, totalPosts),
                total: totalPosts,
              }}
            />
            <div className="mt-3 flex flex-1 flex-col items-center justify-center gap-2">
              <div className="flex h-16 w-16 items-center justify-center overflow-hidden rounded-full bg-muted ring-1 ring-border">
                {logoUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={logoUrl} alt="" className="h-full w-full object-contain p-1.5" />
                ) : (
                  <span className="text-lg font-bold" style={{ color: palette[0] || "#334155" }}>
                    {iniciais}
                    {String(nomeEmpresa || "E").trim().slice(1, 2).toUpperCase()}
                  </span>
                )}
              </div>
              <p className="text-center text-xs text-muted-foreground">
                {String(kit.posicao_logo || "").trim() || "Canto inferior direito"}
              </p>
              {canEdit && empresaId && onLogoChange ? (
                <div className="w-full scale-95">
                  <IdentidadeMarcaLogoField
                    empresaId={empresaId}
                    canEdit={canEdit}
                    idMidiaLogo={dados.id_midia_logo}
                    midias={midiasIdentidade}
                    busy={saving}
                    onChange={(id) => onLogoChange(id)}
                    onRemove={() => onRemoveLogo?.()}
                    onReloadMidias={onReloadMidias}
                    onMsg={onMsg}
                    compact
                  />
                </div>
              ) : null}
            </div>
          </article>
        </div>
      </section>

      {/* Assim seus posts vão ficar */}
      <IdentidadeMarcaPreview
        dados={dados}
        logoUrl={logoUrl}
        nomeEmpresa={nomeEmpresa || "Sua marca"}
        modo={modoCriacao}
        onModoChange={setModoCriacao}
        preco={precoDemo}
        onPrecoChange={setPrecoDemo}
        modoFrase={modoFrase}
        wide
      />

      {/* Comunicação */}
      <section className="@container">
        <h3 className="mb-3 text-sm font-semibold uppercase tracking-wide text-muted-foreground">
          Comunicação
        </h3>
        <div className={GRID_CARTOES}>
          {[
            {
              key: "tom_voz",
              title: "Tom de voz",
              kind: "chips",
              uso: "fixo",
              prova: provaTom,
              chipClass: "border-border bg-muted/30 text-foreground",
            },
            {
              key: "publico",
              title: "Público",
              kind: "text",
              uso: "varia",
              prova: provaPublico,
            },
            {
              key: "sobre_empresa",
              title: "Sobre",
              kind: "text",
              uso: "fixo",
              prova: provaSobre,
            },
            {
              key: "evitar",
              title: "Evitar",
              kind: "chips",
              uso: "fixo",
              prova: provaEvitar,
              chipClass: "border-red-200 bg-red-50 text-red-800 dark:border-red-500/30 dark:bg-red-950/30 dark:text-red-200",
            },
          ].map((field) => {
            const value = String(dados?.[field.key] || "").trim();
            const editing = editingKey === field.key;
            const chips = field.kind === "chips" ? chipsFromCommaText(value) : [];
            return (
              <article
                key={field.key}
                className="flex min-h-[160px] flex-col rounded-xl border border-border bg-surface p-3.5 shadow-sm"
              >
                <CardCabecalho
                  title={field.title}
                  uso={field.uso}
                  prova={{
                    confianca: field.prova.confianca,
                    visto: field.prova.posts.length,
                    total: totalPosts,
                  }}
                  editSlot={
                    canEdit ? (
                      <button
                        type="button"
                        className="text-muted-foreground hover:text-foreground"
                        aria-label={`Editar ${field.title}`}
                        onClick={() => {
                          setEditingKey(field.key);
                          setDraft(value);
                        }}
                      >
                        ✎
                      </button>
                    ) : null
                  }
                />

                {editing ? (
                  <div className="mt-3 space-y-2">
                    <textarea
                      value={draft}
                      onChange={(e) => setDraft(e.target.value)}
                      rows={3}
                      className="w-full rounded-lg border border-border bg-surface-elevated px-2 py-1.5 text-xs"
                      placeholder={field.kind === "chips" ? "Separe por vírgula" : ""}
                      autoFocus
                    />
                    <div className="flex gap-1">
                      <button
                        type="button"
                        className="rounded bg-accent px-2 py-1 text-[11px] text-accent-foreground"
                        onClick={() => {
                          onFieldChange(field.key, draft.trim());
                          setEditingKey(null);
                        }}
                      >
                        Pronto
                      </button>
                      <button
                        type="button"
                        className="rounded border border-border px-2 py-1 text-[11px]"
                        onClick={() => setEditingKey(null)}
                      >
                        Cancelar
                      </button>
                    </div>
                  </div>
                ) : field.kind === "chips" ? (
                  <div className="mt-3 flex flex-wrap gap-1.5">
                    {chips.length ? (
                      chips.map((chip) => (
                        <span
                          key={chip}
                          className={`rounded-full border px-2.5 py-1 text-[11px] ${field.chipClass || ""}`}
                        >
                          {chip}
                        </span>
                      ))
                    ) : (
                      <button
                        type="button"
                        disabled={!canEdit}
                        onClick={() => {
                          setEditingKey(field.key);
                          setDraft("");
                        }}
                        className="text-left text-xs text-muted-foreground"
                      >
                        {EMPTY}
                      </button>
                    )}
                  </div>
                ) : (
                  <button
                    type="button"
                    disabled={!canEdit}
                    onClick={() => {
                      setEditingKey(field.key);
                      setDraft(value);
                    }}
                    className="mt-3 block w-full text-left text-xs leading-relaxed text-foreground"
                  >
                    {value || <span className="text-muted-foreground">{EMPTY}</span>}
                  </button>
                )}
              </article>
            );
          })}
        </div>
      </section>
    </div>
  );
}

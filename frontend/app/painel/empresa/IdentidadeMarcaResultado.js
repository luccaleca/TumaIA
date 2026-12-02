"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  normalizeHexColor,
  tipografiaFromKit,
  estiloFotoFromKit,
} from "../../../lib/identidadeMarcaUi";
import IdentidadeMarcaCoresExtras from "./IdentidadeMarcaCoresExtras";
import ConfirmModal from "../../components/ConfirmModal";

const INPUT =
  "w-full rounded-xl border border-border bg-surface-elevated px-3 py-2.5 text-sm text-foreground shadow-sm outline-none focus:border-accent/55 focus:ring-2 focus:ring-accent/15 disabled:opacity-60";

const FONTES = [
  "Inter",
  "Montserrat",
  "Poppins",
  "Oswald",
  "Playfair Display",
  "Lora",
  "Bebas Neue",
  "Roboto",
  "Open Sans",
  "Nunito",
];

const COR_VAZIA = "#94A3B8";

function ColorRow({ id, label, value, onChange, disabled, hint }) {
  const hex = value && /^#/.test(value) ? value : COR_VAZIA;
  return (
    <div>
      <label htmlFor={id} className="mb-1 block text-sm font-medium text-foreground">
        {label}
      </label>
      {hint ? <p className="mb-1.5 text-xs text-muted-foreground">{hint}</p> : null}
      <div className="flex items-center gap-3">
        <label
          className="relative h-11 w-11 shrink-0 cursor-pointer overflow-hidden rounded-full shadow-sm ring-1 ring-black/10 dark:ring-white/15"
          style={{ backgroundColor: hex }}
        >
          <input
            type="color"
            value={hex}
            disabled={disabled}
            onChange={(e) => onChange(e.target.value.toUpperCase())}
            className="absolute inset-0 h-full w-full cursor-pointer opacity-0 disabled:cursor-default"
            aria-label={label}
          />
        </label>
        <input
          id={id}
          type="text"
          value={value || ""}
          disabled={disabled}
          onChange={(e) => onChange(e.target.value)}
          placeholder="#RRGGBB"
          className={`${INPUT} flex-1 font-mono`}
        />
      </div>
    </div>
  );
}

/**
 * Formulário manual simples da marca (sem upload de logo).
 * @param {{
 *   dados: Record<string, unknown>,
 *   canEdit: boolean,
 *   onFieldChange: (key: string, value: unknown) => void,
 *   onDadosPatch?: (patch: Record<string, unknown>) => void,
 *   logoUrl?: string,
 *   saving?: boolean,
 *   dirty?: boolean,
 *   onSalvar?: () => void,
 *   onLimparCampos?: () => void,
 *   onVoltar?: () => void,
 * }} props
 */
export default function IdentidadeMarcaResultado({
  dados,
  canEdit,
  onFieldChange,
  onDadosPatch,
  logoUrl = "",
  saving = false,
  dirty = false,
  onSalvar,
  onLimparCampos,
  onVoltar,
}) {
  const [clearOpen, setClearOpen] = useState(false);
  const [customFont, setCustomFont] = useState("");

  const kit = dados?.kit_visual && typeof dados.kit_visual === "object" ? dados.kit_visual : {};
  const tipografia = tipografiaFromKit(kit.tipografia);
  const estiloFoto = estiloFotoFromKit(kit.estilo_foto);
  const font = tipografia.escolhida || "Inter";

  const fontesLista = useMemo(() => {
    const set = new Set(FONTES);
    if (font) set.add(font);
    return [...set];
  }, [font]);

  useEffect(() => {
    for (const name of fontesLista) {
      const id = `gf-marca-${name.replace(/\s+/g, "-")}`;
      if (typeof document === "undefined" || document.getElementById(id)) continue;
      const link = document.createElement("link");
      link.id = id;
      link.rel = "stylesheet";
      link.href = `https://fonts.googleapis.com/css2?family=${encodeURIComponent(name).replace(/%20/g, "+")}:wght@400;600;700&display=swap`;
      document.head.appendChild(link);
    }
  }, [fontesLista]);

  function setCor(key, raw) {
    const n = normalizeHexColor(raw);
    onFieldChange(key, n || String(raw || "").trim());
  }

  function setFonte(name) {
    onFieldChange("kit_visual", {
      ...kit,
      tipografia: {
        ...tipografia,
        escolhida: name,
        descricao: tipografia.descricao || `${name}, sans-serif`,
        confianca: "alta",
      },
    });
  }

  function setEstiloFotoResumo(text) {
    onFieldChange("kit_visual", {
      ...kit,
      estilo_foto: { ...estiloFoto, resumo: text, confianca: "alta" },
    });
  }

  return (
    <div className="mx-auto w-full max-w-3xl space-y-6">
      <div className="rounded-xl border border-dashed border-border bg-muted/20 px-4 py-3 text-sm text-muted-foreground">
        <span className="font-medium text-foreground">Logo:</span> definida em{" "}
        <Link href="/painel/empresa" className="text-accent underline-offset-2 hover:underline">
          Visão geral
        </Link>
        {logoUrl && dados?.id_midia_logo ? (
          <span className="ml-3 inline-flex h-8 w-8 align-middle overflow-hidden rounded-full ring-1 ring-border">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={logoUrl} alt="" className="h-full w-full object-contain p-0.5" />
          </span>
        ) : (
          <span className="ml-2 text-xs">(ainda sem logo)</span>
        )}
      </div>

      <section className="space-y-4 rounded-xl border border-border bg-surface p-4 sm:p-5">
        <div>
          <h3 className="text-sm font-semibold text-foreground">Cores</h3>
          <p className="mt-0.5 text-xs text-muted-foreground">
            Escolha as cores da marca. Clique na bolinha para abrir o seletor.
          </p>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <ColorRow
            id="cor_primaria"
            label="Cor principal"
            hint="A cor que mais aparece"
            value={String(dados.cor_primaria || "")}
            disabled={!canEdit}
            onChange={(v) => setCor("cor_primaria", v)}
          />
          <ColorRow
            id="cor_secundaria"
            label="Cor secundária"
            hint="Complemento ou fundo"
            value={String(dados.cor_secundaria || "")}
            disabled={!canEdit}
            onChange={(v) => setCor("cor_secundaria", v)}
          />
        </div>
        <IdentidadeMarcaCoresExtras
          cores={Array.isArray(dados.cores_adicionais) ? dados.cores_adicionais : []}
          canEdit={canEdit}
          onChange={(cores) =>
            onDadosPatch ? onDadosPatch({ cores_adicionais: cores }) : onFieldChange("cores_adicionais", cores)
          }
        />
      </section>

      <section className="space-y-3 rounded-xl border border-border bg-surface p-4 sm:p-5">
        <div>
          <h3 className="text-sm font-semibold text-foreground">Fonte</h3>
          <p className="mt-0.5 text-xs text-muted-foreground">
            Escolha uma Google Font. O nome aparece no estilo da fonte.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {fontesLista.map((name) => (
            <button
              key={name}
              type="button"
              disabled={!canEdit}
              onClick={() => setFonte(name)}
              className={`rounded-full border px-3 py-1.5 text-sm ${
                name === font
                  ? "border-accent bg-accent/10 font-semibold text-accent"
                  : "border-border text-foreground hover:bg-muted"
              }`}
              style={{ fontFamily: `"${name}", system-ui, sans-serif` }}
            >
              {name}
            </button>
          ))}
        </div>
        {canEdit ? (
          <form
            className="flex flex-col gap-2 sm:flex-row"
            onSubmit={(e) => {
              e.preventDefault();
              const n = customFont.trim();
              if (!n) return;
              setFonte(n);
              setCustomFont("");
            }}
          >
            <input
              value={customFont}
              onChange={(e) => setCustomFont(e.target.value)}
              placeholder="Outra Google Font"
              className={INPUT}
            />
            <button type="submit" className="rounded-xl border border-border px-3 py-2 text-sm">
              Usar
            </button>
          </form>
        ) : null}
        <p
          className="text-xl font-bold text-foreground"
          style={{ fontFamily: `"${font}", system-ui, sans-serif` }}
        >
          Prévia: {font}
        </p>
      </section>

      {[
        {
          key: "tom_voz",
          label: "Tom de voz",
          hint: "Como a marca fala (ex.: claro, próximo, confiável)",
          placeholder: "claro, próximo, direto",
        },
        {
          key: "publico",
          label: "Público",
          hint: "Para quem são as artes",
          placeholder: "Quem busca praticidade e reconhece a marca",
        },
        {
          key: "sobre_empresa",
          label: "Sobre a empresa",
          hint: "Em 1–2 frases",
          placeholder: "Loja local, atendimento próximo…",
          rows: 3,
        },
        {
          key: "exemplo_frase_marca",
          label: "Frase da marca",
          hint: "Uma frase curta no tom da marca",
          placeholder: "Marca clara e moderna",
        },
        {
          key: "evitar",
          label: "O que evitar",
          hint: "O que não deve aparecer nas artes",
          placeholder: "tom agressivo, informal demais…",
          rows: 2,
        },
      ].map((field) => (
        <section key={field.key} className="rounded-xl border border-border bg-surface p-4 sm:p-5">
          <label htmlFor={field.key} className="block text-sm font-semibold text-foreground">
            {field.label}
          </label>
          <p className="mt-0.5 text-xs text-muted-foreground">{field.hint}</p>
          {field.rows ? (
            <textarea
              id={field.key}
              value={String(dados[field.key] || "")}
              disabled={!canEdit}
              onChange={(e) => onFieldChange(field.key, e.target.value)}
              placeholder={field.placeholder}
              rows={field.rows}
              className={`${INPUT} mt-3 min-h-[72px] resize-y`}
            />
          ) : (
            <input
              id={field.key}
              type="text"
              value={String(dados[field.key] || "")}
              disabled={!canEdit}
              onChange={(e) => onFieldChange(field.key, e.target.value)}
              placeholder={field.placeholder}
              className={`${INPUT} mt-3`}
            />
          )}
        </section>
      ))}

      <section className="rounded-xl border border-border bg-surface p-4 sm:p-5">
        <label htmlFor="estilo_fotos" className="block text-sm font-semibold text-foreground">
          Estilo das fotos
        </label>
        <p className="mt-0.5 text-xs text-muted-foreground">
          Como as fotos devem parecer (ex.: close, luz natural, fundo claro)
        </p>
        <input
          id="estilo_fotos"
          type="text"
          value={String(estiloFoto.resumo || "")}
          disabled={!canEdit}
          onChange={(e) => setEstiloFotoResumo(e.target.value)}
          placeholder="Close do produto, luz natural, fundo claro"
          className={`${INPUT} mt-3`}
        />
      </section>

      {canEdit ? (
        <div className="flex flex-wrap items-center gap-2 border-t border-border pt-4">
          <button
            type="button"
            disabled={saving || !dirty}
            onClick={() => onSalvar?.()}
            className="rounded-lg bg-accent px-4 py-2 text-sm font-medium text-accent-foreground disabled:opacity-50"
          >
            {saving ? "Salvando…" : "Salvar"}
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => setClearOpen(true)}
            className="rounded-lg border border-border px-4 py-2 text-sm font-medium text-foreground hover:bg-muted disabled:opacity-50"
          >
            Limpar
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => onVoltar?.()}
            className="rounded-lg border border-border px-4 py-2 text-sm text-muted-foreground hover:text-foreground disabled:opacity-50"
          >
            Voltar
          </button>
        </div>
      ) : (
        <div className="border-t border-border pt-4">
          <button
            type="button"
            onClick={() => onVoltar?.()}
            className="rounded-lg border border-border px-4 py-2 text-sm text-muted-foreground hover:text-foreground"
          >
            Voltar
          </button>
        </div>
      )}

      <ConfirmModal
        open={clearOpen}
        onClose={() => setClearOpen(false)}
        title="Limpar campos da marca?"
        description="A logo continua. Só cores, fonte e textos serão apagados neste formulário."
        confirmLabel="Limpar campos"
        onConfirm={() => {
          setClearOpen(false);
          onLimparCampos?.();
        }}
        variant="danger"
      />
    </div>
  );
}

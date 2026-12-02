"use client";

import { useEffect, useState } from "react";
import {
  fetchIdentidadeAnaliseJob,
  paletteFromDados,
  tipografiaFromKit,
} from "../../../lib/identidadeMarcaUi";
import IdentidadeMarcaInstagramTab from "./IdentidadeMarcaInstagramTab";
import IdentidadeMarcaResultado from "./IdentidadeMarcaResultado";
import EmpresaSectionPanel from "./EmpresaSectionPanel";
import { useIdentidadeMarca } from "./useIdentidadeMarca";

/**
 * @typedef {'home' | 'manual' | 'instagram' | 'analise_ok'} MarcaMode
 */

function jobSeenKey(empresaId) {
  return `tumaia-marca-analise-seen:${empresaId}`;
}

/**
 * Aba Marca — home com 2 cartões; formulário manual e fluxo Instagram.
 * @param {{
 *   empresaId: string,
 *   canEdit: boolean,
 *   siteEmpresa?: string,
 *   onEmpresaLogoSynced?: () => void,
 *   nomeEmpresa?: string,
 * }} props
 */
export default function IdentidadeMarcaSection({
  empresaId,
  canEdit,
  onEmpresaLogoSynced,
  nomeEmpresa = "",
}) {
  /** @type {[MarcaMode, function(MarcaMode): void]} */
  const [mode, setMode] = useState(/** @type {MarcaMode} */ ("home"));
  const [analiseEmAndamento, setAnaliseEmAndamento] = useState(false);
  const marca = useIdentidadeMarca({
    empresaId,
    canEdit,
    onEmpresaLogoSynced,
  });

  // Job persiste no backend: ao abrir a aba, retoma análise ativa ou resultado pronto.
  useEffect(() => {
    if (!empresaId) return undefined;
    let cancelled = false;
    (async () => {
      try {
        const job = await fetchIdentidadeAnaliseJob(empresaId);
        if (cancelled || !job) return;
        const st = String(job.status || "");
        if (st === "queued" || st === "running") {
          setAnaliseEmAndamento(true);
          setMode((m) => (m === "home" ? "instagram" : m));
          return;
        }
        setAnaliseEmAndamento(false);
        if (st === "completed" && job.dados_resultado && job.id_job) {
          let seen = false;
          try {
            seen = sessionStorage.getItem(jobSeenKey(empresaId)) === String(job.id_job);
          } catch {
            seen = false;
          }
          if (!seen) {
            setMode((m) => (m === "home" ? "instagram" : m));
          }
        }
      } catch {
        /* ignore */
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [empresaId]);

  if (!empresaId) return null;

  const {
    loading,
    saving,
    msg,
    msgKind,
    setMsg,
    onMsg,
    dados,
    dirty,
    lockedFields,
    hasManualEdits,
    hasBrand,
    logoUrl,
    flowKey,
    bumpFlow,
    onFieldChange,
    onDadosPatch,
    onSave,
    onApplyResultado,
    clearCamposSemLogo,
  } = marca;

  const palette = paletteFromDados(dados);
  const kit = dados?.kit_visual && typeof dados.kit_visual === "object" ? dados.kit_visual : {};
  const tipografia = tipografiaFromKit(kit.tipografia);
  const font = tipografia.escolhida || "Inter";
  const frase =
    String(dados?.exemplo_frase_marca || dados?.frase_marca || "").trim() ||
    "Marca clara e moderna.";

  function goHome() {
    setMode("home");
  }

  function openManual() {
    setMode("manual");
  }

  function openInstagram() {
    bumpFlow();
    setMode("instagram");
  }

  function retomarAnalise() {
    setMode("instagram");
  }

  async function salvarEVoltar() {
    const ok = await onSave();
    if (ok || !dirty) goHome();
  }

  return (
    <EmpresaSectionPanel
      id="identidade-marca"
      title="Marca"
      description="Cores, fonte e o jeito da sua empresa — o Tuma usa isso em toda arte."
    >
      <div className="space-y-4 p-3 sm:p-4">
        {loading ? <p className="text-sm text-muted-foreground">Carregando…</p> : null}

        {mode === "home" ? (
          <div className="mx-auto w-full max-w-3xl space-y-4">
            {analiseEmAndamento ? (
              <div className="flex flex-wrap items-center gap-3 rounded-xl border border-accent/40 bg-accent-muted px-4 py-3">
                <p className="min-w-0 flex-1 text-sm font-semibold text-foreground">
                  Análise em andamento
                </p>
                <button
                  type="button"
                  className="rounded-lg bg-accent px-3 py-1.5 text-sm font-medium text-accent-foreground"
                  onClick={retomarAnalise}
                >
                  Continuar
                </button>
              </div>
            ) : null}

            {hasBrand ? (
              <div className="flex flex-wrap items-center gap-3 rounded-xl border border-border bg-surface px-4 py-3">
                <span className="text-sm font-semibold text-foreground">Marca salva</span>
                <div className="flex flex-wrap items-center gap-2">
                  {palette.slice(0, 5).map((hex) => (
                    <span
                      key={hex}
                      className="h-5 w-5 rounded-full ring-1 ring-black/10 dark:ring-white/15"
                      style={{ backgroundColor: hex }}
                      title={hex}
                    />
                  ))}
                  <span
                    className="text-sm font-medium text-foreground"
                    style={{ fontFamily: `"${font}", system-ui, sans-serif` }}
                  >
                    {font}
                  </span>
                </div>
                <button
                  type="button"
                  className="ml-auto rounded-lg border border-border px-3 py-1.5 text-sm font-medium text-foreground hover:bg-muted"
                  onClick={openManual}
                >
                  Ver detalhes
                </button>
              </div>
            ) : null}

            <div className="grid gap-3 sm:grid-cols-2">
              <button
                type="button"
                disabled={!canEdit && !hasBrand}
                onClick={openManual}
                className="rounded-2xl border border-border bg-surface p-6 text-left shadow-sm transition hover:border-accent/50 hover:bg-muted/30 disabled:cursor-not-allowed disabled:opacity-60 sm:p-8"
              >
                <p className="text-base font-semibold text-foreground">Preencher manualmente</p>
                <p className="mt-2 text-sm text-muted-foreground">
                  Escreva o jeito da sua marca e escolha as cores.
                </p>
              </button>
              <button
                type="button"
                disabled={!canEdit}
                onClick={openInstagram}
                className="rounded-2xl border border-border bg-surface p-6 text-left shadow-sm transition hover:border-accent/50 hover:bg-muted/30 disabled:cursor-not-allowed disabled:opacity-60 sm:p-8"
              >
                <p className="text-base font-semibold text-foreground">Analisar pelo Instagram</p>
                <p className="mt-2 text-sm text-muted-foreground">
                  A gente lê seus posts e monta a marca pra você.
                </p>
              </button>
            </div>

            {!canEdit ? (
              <p className="text-center text-xs text-muted-foreground">
                Sem permissão de edição — você pode ver a marca salva em Ver detalhes.
              </p>
            ) : null}
          </div>
        ) : null}

        {mode === "manual" ? (
          <IdentidadeMarcaResultado
            dados={dados}
            canEdit={canEdit}
            onFieldChange={onFieldChange}
            onDadosPatch={onDadosPatch}
            logoUrl={logoUrl}
            saving={saving}
            dirty={dirty}
            onSalvar={() => void salvarEVoltar()}
            onLimparCampos={clearCamposSemLogo}
            onVoltar={goHome}
          />
        ) : null}

        {mode === "instagram" ? (
          <IdentidadeMarcaInstagramTab
            key={flowKey}
            empresaId={empresaId}
            canEdit={canEdit}
            dados={dados}
            lockedFields={lockedFields}
            onApplyResultado={onApplyResultado}
            onMsg={onMsg}
            hasManualEdits={hasManualEdits}
            hasSavedBrand={hasBrand}
            onAnaliseConcluida={() => {
              setAnaliseEmAndamento(false);
              setMode("analise_ok");
            }}
            onAnaliseAtivaChange={setAnaliseEmAndamento}
            onVoltar={goHome}
          />
        ) : null}

        {mode === "analise_ok" ? (
          <div className="mx-auto w-full max-w-3xl">
            <div className="rounded-2xl border border-border bg-surface p-5 shadow-sm sm:p-6">
              <p className="text-base font-semibold text-foreground">Marca analisada ✓</p>
              <p className="mt-1 text-sm text-muted-foreground">
                Resumo do que a gente montou
                {nomeEmpresa ? ` para ${nomeEmpresa}` : ""}. Confira e salve.
              </p>
              <p className="mt-3 text-sm italic text-foreground">{frase}</p>
              <div className="mt-3 flex flex-wrap items-center gap-2">
                {palette.slice(0, 5).map((hex) => (
                  <span
                    key={hex}
                    className="h-6 w-6 rounded-full ring-1 ring-black/10 dark:ring-white/15"
                    style={{ backgroundColor: hex }}
                    title={hex}
                  />
                ))}
                <span
                  className="text-sm font-semibold text-foreground"
                  style={{ fontFamily: `"${font}", system-ui, sans-serif` }}
                >
                  {font}
                </span>
              </div>
              <div className="mt-5 flex flex-wrap gap-2">
                {canEdit ? (
                  <button
                    type="button"
                    disabled={saving || !dirty}
                    onClick={() => void salvarEVoltar()}
                    className="rounded-lg bg-accent px-4 py-2 text-sm font-medium text-accent-foreground disabled:opacity-50"
                  >
                    {saving ? "Salvando…" : "Salvar"}
                  </button>
                ) : null}
                <button
                  type="button"
                  onClick={openManual}
                  className="rounded-lg border border-border px-4 py-2 text-sm font-medium text-foreground hover:bg-muted"
                >
                  Ver detalhes
                </button>
                <button
                  type="button"
                  onClick={goHome}
                  className="rounded-lg border border-border px-4 py-2 text-sm text-muted-foreground hover:text-foreground"
                >
                  Voltar
                </button>
              </div>
            </div>
          </div>
        ) : null}

        {msg ? (
          <div
            className={`mx-auto flex w-full max-w-3xl items-start gap-2 rounded-lg border px-3 py-2 text-sm ${
              msgKind === "err"
                ? "border-red-300 bg-red-50 text-red-900 dark:border-red-500/35 dark:bg-red-950/40 dark:text-red-100"
                : "border-accent/30 bg-accent-muted text-foreground"
            }`}
            role={msgKind === "err" ? "alert" : "status"}
          >
            <p className="min-w-0 flex-1">{msg}</p>
            <button
              type="button"
              className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full opacity-70"
              onClick={() => setMsg("")}
              aria-label="Fechar mensagem"
            >
              ×
            </button>
          </div>
        ) : null}

      </div>
    </EmpresaSectionPanel>
  );
}

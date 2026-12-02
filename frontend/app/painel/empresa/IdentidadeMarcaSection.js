"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { authApiFetchWithToken, formatAuthError } from "../../../lib/auth";
import {
  calcCompletudeLocal,
  dadosFromApi,
  emptyDados,
  fetchMidiasIdentidade,
  identitySnapshot,
  temConteudoIdentidade,
} from "../../../lib/identidadeMarcaUi";
import { toUserMessage } from "../../../lib/userMessages";
import IdentidadeMarcaInstagramTab from "./IdentidadeMarcaInstagramTab";
import IdentidadeMarcaProgressBar from "./IdentidadeMarcaProgressBar";
import IdentidadeMarcaLogoField from "./IdentidadeMarcaLogoField";
import IdentidadeMarcaResultado from "./IdentidadeMarcaResultado";
import EmpresaSectionPanel from "./EmpresaSectionPanel";
import ConfirmModal from "../../components/ConfirmModal";

const STEPS = [
  { id: 1, label: "Instagram" },
  { id: 2, label: "Análise" },
  { id: 3, label: "Sua marca" },
];

/**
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
  siteEmpresa = "",
  onEmpresaLogoSynced,
  nomeEmpresa = "",
}) {
  const [step, setStep] = useState(/** @type {1 | 2 | 3} */ (1));
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState("");
  const [msgKind, setMsgKind] = useState(/** @type {'ok' | 'err'} */ ("ok"));
  const [dados, setDados] = useState(emptyDados);
  const [savedSnap, setSavedSnap] = useState(() => identitySnapshot(emptyDados));
  const [completude, setCompletude] = useState(null);
  const [midiasIdentidade, setMidiasIdentidade] = useState([]);
  const [lockedFields, setLockedFields] = useState(() => new Set());
  const [postsBase, setPostsBase] = useState(/** @type {Array<{ id_temp?: string, thumb_url?: string | null }>} */ ([]));
  const [clearConfirmOpen, setClearConfirmOpen] = useState(false);
  const [flowKey, setFlowKey] = useState(0);

  const dirty = useMemo(() => identitySnapshot(dados) !== savedSnap, [dados, savedSnap]);
  const hasManualEdits = lockedFields.size > 0;

  const onMsg = useCallback((text, kind) => {
    setMsg(text);
    setMsgKind(kind);
  }, []);

  const loadIdentidade = useCallback(async () => {
    if (!empresaId) return;
    setLoading(true);
    const result = await authApiFetchWithToken(`/empresas/${empresaId}/identidade`);
    setLoading(false);
    if (!result.ok || result.networkError) {
      console.error("IdentidadeMarcaSection.load:", result.networkError || result.json);
      onMsg(
        toUserMessage(result.networkError || formatAuthError(result.json) || "Falha ao carregar.", "identidade"),
        "err",
      );
      return;
    }
    const id = result.json?.identidade;
    const nextDados = dadosFromApi(id?.dados);
    setDados(nextDados);
    setSavedSnap(identitySnapshot(nextDados));
    setCompletude(id?.completude || null);
    setLockedFields(new Set());
    if (temConteudoIdentidade(nextDados)) setStep(3);
    else setStep(1);
  }, [empresaId, onMsg]);

  const loadMidiasIdentidade = useCallback(async () => {
    if (!empresaId) return;
    setMidiasIdentidade(await fetchMidiasIdentidade(empresaId));
  }, [empresaId]);

  useEffect(() => {
    void loadIdentidade();
    void loadMidiasIdentidade();
  }, [loadIdentidade, loadMidiasIdentidade, empresaId]);

  function markLocked(key) {
    setLockedFields((prev) => {
      const next = new Set(prev);
      next.add(key);
      if (key === "cor_primaria" || key === "cor_secundaria" || key === "cores_adicionais") {
        next.add("cor_primaria");
        next.add("cor_secundaria");
        next.add("cores_adicionais");
      }
      return next;
    });
  }

  function onFieldChange(key, value) {
    markLocked(key);
    setDados((s) => {
      const next = { ...s, [key]: value };
      setCompletude(calcCompletudeLocal(next));
      return next;
    });
  }

  function onDadosPatch(patch) {
    for (const k of Object.keys(patch || {})) markLocked(k);
    setDados((s) => {
      const next = { ...s, ...patch };
      setCompletude(calcCompletudeLocal(next));
      return next;
    });
  }

  async function persistIdentidade(nextDados, okMessage) {
    if (!empresaId || !canEdit) return false;
    setSaving(true);
    onMsg("Salvando…", "ok");
    const result = await authApiFetchWithToken(`/empresas/${empresaId}/identidade`, {
      method: "PUT",
      body: JSON.stringify(nextDados),
    });
    setSaving(false);
    if (!result.ok || result.networkError) {
      console.error("IdentidadeMarcaSection.save:", result.networkError || result.json);
      onMsg(
        toUserMessage(result.networkError || formatAuthError(result.json) || "Não foi possível salvar.", "generic"),
        "err",
      );
      return false;
    }
    const id = result.json?.identidade;
    const loaded = dadosFromApi(id?.dados);
    setDados(loaded);
    setSavedSnap(identitySnapshot(loaded));
    setCompletude(id?.completude || null);
    onEmpresaLogoSynced?.();
    onMsg(okMessage || "Marca salva!", "ok");
    return true;
  }

  async function onLogoChange(idMidia) {
    markLocked("id_midia_logo");
    const nextDados = { ...dados, id_midia_logo: idMidia };
    setDados(nextDados);
    setCompletude(calcCompletudeLocal(nextDados));
    await persistIdentidade(nextDados, "Marca salva!");
    void loadMidiasIdentidade();
  }

  async function onRemoveLogo() {
    if (!empresaId || !canEdit || saving) return;
    const idMidia = String(dados.id_midia_logo ?? "").trim();
    if (!idMidia) return;

    setSaving(true);
    onMsg("Removendo logo…", "ok");

    const del = await authApiFetchWithToken(`/empresas/${empresaId}/midias/${idMidia}`, {
      method: "DELETE",
    });
    if (!del.ok && !del.networkError && del.status !== 404) {
      setSaving(false);
      console.error("IdentidadeMarcaSection.logo:", del.networkError || del.json);
      onMsg(
        toUserMessage(del.networkError || formatAuthError(del.json) || "Não foi possível remover a logo.", "upload"),
        "err",
      );
      return;
    }

    const nextDados = { ...dados, id_midia_logo: null };
    setSaving(false);
    const ok = await persistIdentidade(nextDados, "Marca salva!");
    if (ok) void loadMidiasIdentidade();
  }

  async function onSave() {
    if (!dirty) return;
    await persistIdentidade(dados, "Marca salva!");
  }

  function onDesfazer() {
    try {
      const parsed = JSON.parse(savedSnap);
      const restored = dadosFromApi(parsed);
      setDados(restored);
      setCompletude(calcCompletudeLocal(restored));
      setLockedFields(new Set());
      onMsg("Alterações desfeitas.", "ok");
    } catch {
      void loadIdentidade();
    }
  }

  function requestClearIdentidade() {
    if (!empresaId || !canEdit || saving) return;
    setClearConfirmOpen(true);
  }

  async function confirmClearIdentidade() {
    if (!empresaId || !canEdit || saving) return;
    setClearConfirmOpen(false);
    setSaving(true);
    onMsg("Limpando…", "ok");
    const result = await authApiFetchWithToken(`/empresas/${empresaId}/identidade`, {
      method: "DELETE",
    });
    setSaving(false);
    if (!result.ok || result.networkError) {
      console.error("IdentidadeMarcaSection.limpar:", result.networkError || result.json);
      onMsg(
        toUserMessage(result.networkError || formatAuthError(result.json) || "Não foi possível limpar.", "generic"),
        "err",
      );
      return;
    }

    const id = result.json?.identidade;
    const next = dadosFromApi(id?.dados);
    setDados(next);
    setSavedSnap(identitySnapshot(next));
    setCompletude(id?.completude || calcCompletudeLocal(emptyDados));
    setLockedFields(new Set());
    setPostsBase([]);
    setStep(1);
    setFlowKey((k) => k + 1);
    void loadMidiasIdentidade();
    onEmpresaLogoSynced?.();
    onMsg("Marca limpa.", "ok");
  }

  function onApplyResultado(nextDados, meta) {
    const loaded = dadosFromApi(nextDados);
    setDados(loaded);
    setCompletude(calcCompletudeLocal(loaded));
    if (Array.isArray(meta?.postsBase)) setPostsBase(meta.postsBase);
  }

  function startAnalisarDeNovo() {
    setStep(1);
    setFlowKey((k) => k + 1);
  }

  if (!empresaId) return null;

  const compLocal = calcCompletudeLocal(dados);
  const pct = completude?.percentual ?? compLocal.percentual;
  const pronto = completude?.pronto_para_imagem ?? compLocal.pronto_para_imagem;
  const logoMidia = dados.id_midia_logo
    ? midiasIdentidade.find((m) => String(m.id_midia) === String(dados.id_midia_logo))
    : null;
  const logoUrl = logoMidia?.url_arquivo ? String(logoMidia.url_arquivo) : "";

  return (
    <EmpresaSectionPanel
      id="identidade-marca"
      title="Marca"
      description="Logo, cores e o jeito da sua empresa — o Tuma usa isso em toda arte."
    >
      <div className="space-y-5 p-3 sm:p-4">
        {loading ? <p className="text-sm text-muted-foreground">Carregando…</p> : null}

        <nav aria-label="Passos da marca" className="flex flex-wrap gap-2">
          {STEPS.map((s) => {
            const active = step === s.id;
            const done = step > s.id;
            return (
              <div
                key={s.id}
                className={`flex items-center gap-2 rounded-full border px-3 py-1.5 text-xs font-medium ${
                  active
                    ? "border-accent bg-accent-muted/50 text-foreground"
                    : done
                      ? "border-border bg-surface text-accent"
                      : "border-border bg-surface text-muted-foreground"
                }`}
              >
                <span
                  className={`inline-flex h-5 w-5 items-center justify-center rounded-full text-[10px] font-bold ${
                    active || done ? "bg-accent text-accent-foreground" : "bg-muted text-muted-foreground"
                  }`}
                >
                  {s.id}
                </span>
                {s.label}
              </div>
            );
          })}
        </nav>

        {step !== 3 ? (
          <>
            <IdentidadeMarcaProgressBar
              percentual={pct}
              prontoParaImagem={pronto}
              dados={dados}
              batchLabel={
                pronto
                  ? "Pronto para artes — logo, cores e jeito ok."
                  : "Falta logo, cores ou um jeito da marca."
              }
            />
            <IdentidadeMarcaLogoField
              empresaId={empresaId}
              canEdit={canEdit}
              idMidiaLogo={dados.id_midia_logo}
              midias={midiasIdentidade}
              busy={saving}
              onChange={(id) => void onLogoChange(id)}
              onRemove={() => void onRemoveLogo()}
              onReloadMidias={loadMidiasIdentidade}
              onMsg={onMsg}
            />
          </>
        ) : null}

        <div className="min-w-0 space-y-5">
          <IdentidadeMarcaInstagramTab
            key={flowKey}
            empresaId={empresaId}
            canEdit={canEdit}
            dados={dados}
            lockedFields={lockedFields}
            step={step}
            onStepChange={setStep}
            onApplyResultado={onApplyResultado}
            onMsg={onMsg}
            hasManualEdits={hasManualEdits}
            hasSavedBrand={temConteudoIdentidade(dados) && identitySnapshot(dados) === savedSnap}
          />

          {step === 3 ? (
            <IdentidadeMarcaResultado
              dados={dados}
              canEdit={canEdit}
              onFieldChange={onFieldChange}
              onDadosPatch={onDadosPatch}
              postsBase={postsBase}
              visible
              nomeEmpresa={nomeEmpresa || "Sua Empresa"}
              logoUrl={logoUrl}
              empresaId={empresaId}
              midiasIdentidade={midiasIdentidade}
              saving={saving}
              onLogoChange={(id) => void onLogoChange(id)}
              onRemoveLogo={() => void onRemoveLogo()}
              onReloadMidias={loadMidiasIdentidade}
              onMsg={onMsg}
              onAnalisarDeNovo={startAnalisarDeNovo}
              onSalvar={() => void onSave()}
              dirty={dirty}
            />
          ) : null}
        </div>

        {msg ? (
          <div
            className={`flex items-start gap-2 rounded-lg border px-3 py-2 text-sm ${
              msgKind === "err"
                ? "border-red-300 bg-red-50 text-red-900 dark:border-red-500/35 dark:bg-red-950/40 dark:text-red-100"
                : "border-accent/30 bg-accent-muted text-foreground"
            }`}
            role={msgKind === "err" ? "alert" : "status"}
          >
            <p className="min-w-0 flex-1">{msg}</p>
            <button
              type="button"
              className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full opacity-70 transition hover:bg-black/5 hover:opacity-100 dark:hover:bg-white/10"
              onClick={() => setMsg("")}
              aria-label="Fechar mensagem"
              title="Fechar"
            >
              <span aria-hidden className="text-lg leading-none">
                ×
              </span>
            </button>
          </div>
        ) : null}
      </div>

      {canEdit ? (
        <div className="sticky bottom-0 z-10 flex flex-wrap items-center gap-2 border-t border-border bg-surface/95 px-4 py-3 backdrop-blur sm:px-5">
          {dirty ? (
            <span className="mr-auto text-xs font-medium text-amber-800 dark:text-amber-200">
              Alterações não salvas
            </span>
          ) : (
            <span className="mr-auto text-xs text-muted-foreground">Tudo salvo</span>
          )}
          <button
            type="button"
            disabled={saving || !dirty}
            onClick={onDesfazer}
            className="rounded-lg border border-border px-4 py-2 text-sm font-medium text-foreground transition disabled:opacity-50 hover:bg-muted"
          >
            Desfazer alterações
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={requestClearIdentidade}
            className="rounded-lg border border-red-400/70 px-4 py-2 text-sm font-medium text-red-800 transition disabled:opacity-60 hover:bg-red-100 dark:border-red-500/45 dark:font-normal dark:text-red-300 dark:hover:bg-red-950/45"
          >
            Limpar
          </button>
          <button
            type="button"
            disabled={saving || !dirty}
            onClick={() => void onSave()}
            className="rounded-lg bg-accent px-4 py-2 text-sm font-medium text-accent-foreground transition duration-200 disabled:opacity-60 enabled:hover:scale-[1.02] enabled:active:scale-[0.98]"
          >
            {saving ? "Salvando…" : "Salvar minha marca"}
          </button>
        </div>
      ) : null}

      <ConfirmModal
        open={clearConfirmOpen}
        onClose={() => !saving && setClearConfirmOpen(false)}
        title="Limpar marca"
        description="Remove logo, cores e textos da marca. Não dá para desfazer."
        confirmLabel="Limpar"
        onConfirm={confirmClearIdentidade}
        busy={saving}
        variant="danger"
      />
    </EmpresaSectionPanel>
  );
}

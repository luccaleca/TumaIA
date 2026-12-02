"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { authApiFetchWithToken, formatAuthError } from "../../../lib/auth";
import {
  calcCompletudeLocal,
  dadosFromApi,
  emptyDados,
  fetchMidiasIdentidade,
  identitySnapshot,
  paletteFromDados,
  tipografiaFromKit,
  temConteudoIdentidade,
} from "../../../lib/identidadeMarcaUi";
import { toUserMessage } from "../../../lib/userMessages";

/**
 * Campos importantes vazios/incertos para o aviso "N itens para conferir".
 * @param {Record<string, unknown>} dados
 */
export function camposParaConferir(dados) {
  const d = dados && typeof dados === "object" ? dados : {};
  const kit = d.kit_visual && typeof d.kit_visual === "object" ? d.kit_visual : {};
  const tipografia = tipografiaFromKit(kit.tipografia);
  const palette = paletteFromDados(d);
  const itens = [];
  if (!String(d.id_midia_logo || "").trim()) itens.push("logo");
  if (!palette.length) itens.push("cores");
  if (!tipografia.escolhida || tipografia.confianca === "baixa" || tipografia.confianca === "media") {
    itens.push("fonte");
  }
  return itens;
}

/**
 * Estado e handlers da identidade da marca (aba + página de detalhes).
 * @param {{
 *   empresaId: string,
 *   canEdit: boolean,
 *   onEmpresaLogoSynced?: () => void,
 * }} opts
 */
export function useIdentidadeMarca({ empresaId, canEdit, onEmpresaLogoSynced }) {
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState("");
  const [msgKind, setMsgKind] = useState(/** @type {'ok' | 'err'} */ ("ok"));
  const [dados, setDados] = useState(emptyDados);
  const [savedSnap, setSavedSnap] = useState(() => identitySnapshot(emptyDados));
  const [completude, setCompletude] = useState(null);
  const [midiasIdentidade, setMidiasIdentidade] = useState([]);
  const [lockedFields, setLockedFields] = useState(() => new Set());
  const [postsBase, setPostsBase] = useState(
    /** @type {Array<{ id_temp?: string, thumb_url?: string | null }>} */ ([]),
  );
  const [clearConfirmOpen, setClearConfirmOpen] = useState(false);
  const [flowKey, setFlowKey] = useState(0);

  const dirty = useMemo(() => identitySnapshot(dados) !== savedSnap, [dados, savedSnap]);
  const hasManualEdits = lockedFields.size > 0;
  const hasBrand = temConteudoIdentidade(dados);
  const conferir = useMemo(() => camposParaConferir(dados), [dados]);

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
      console.error("useIdentidadeMarca.load:", result.networkError || result.json);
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
      console.error("useIdentidadeMarca.save:", result.networkError || result.json);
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
      console.error("useIdentidadeMarca.logo:", del.networkError || del.json);
      onMsg(
        toUserMessage(del.networkError || formatAuthError(del.json) || "Não foi possível remover a logo.", "upload"),
        "err",
      );
      return;
    }

    const nextDados = { ...dados, id_midia_logo: null };
    setMidiasIdentidade((list) =>
      (Array.isArray(list) ? list : []).filter((m) => String(m.id_midia) !== idMidia),
    );
    setSaving(false);
    const ok = await persistIdentidade(nextDados, "Marca salva!");
    if (ok) {
      void loadMidiasIdentidade();
      onEmpresaLogoSynced?.();
    }
  }

  async function onSave() {
    if (!dirty) return false;
    return persistIdentidade(dados, "Marca salva!");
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

  /** Limpa cores/fonte/textos no formulário; preserva id_midia_logo (não persiste sozinho). */
  function clearCamposSemLogo() {
    const logo = dados?.id_midia_logo ?? null;
    const next = dadosFromApi({ ...emptyDados, id_midia_logo: logo });
    setDados(next);
    setCompletude(calcCompletudeLocal(next));
    setLockedFields(new Set());
    setPostsBase([]);
    onMsg("Campos limpos. A logo continua.", "ok");
  }

  function requestClearIdentidade() {
    if (!empresaId || !canEdit || saving) return;
    setClearConfirmOpen(true);
  }

  async function confirmClearIdentidade() {
    if (!empresaId || !canEdit || saving) return false;
    setClearConfirmOpen(false);
    setSaving(true);
    onMsg("Limpando…", "ok");
    const result = await authApiFetchWithToken(`/empresas/${empresaId}/identidade`, {
      method: "DELETE",
    });
    setSaving(false);
    if (!result.ok || result.networkError) {
      console.error("useIdentidadeMarca.limpar:", result.networkError || result.json);
      onMsg(
        toUserMessage(result.networkError || formatAuthError(result.json) || "Não foi possível limpar.", "generic"),
        "err",
      );
      return false;
    }

    const id = result.json?.identidade;
    const next = dadosFromApi(id?.dados || emptyDados);
    setDados(next);
    setSavedSnap(identitySnapshot(next));
    setCompletude(id?.completude || calcCompletudeLocal(emptyDados));
    setLockedFields(new Set());
    setPostsBase([]);
    setMidiasIdentidade([]);
    setFlowKey((k) => k + 1);
    void loadMidiasIdentidade();
    onEmpresaLogoSynced?.();
    onMsg("Marca limpa.", "ok");
    return true;
  }

  /**
   * Aplica resultado da análise; opcionalmente persiste.
   * @param {Record<string, unknown>} nextDados
   * @param {{ postsBase?: Array<{ id_temp?: string, thumb_url?: string | null }>, persist?: boolean }} [meta]
   */
  async function onApplyResultado(nextDados, meta = {}) {
    const loaded = dadosFromApi(nextDados);
    setDados(loaded);
    setCompletude(calcCompletudeLocal(loaded));
    if (Array.isArray(meta?.postsBase)) setPostsBase(meta.postsBase);
    if (meta?.persist && canEdit) {
      return persistIdentidade(loaded, "Análise concluída. Revise e salve se quiser ajustar.");
    }
    return true;
  }

  function bumpFlow() {
    setFlowKey((k) => k + 1);
  }

  const logoMidia = dados.id_midia_logo
    ? midiasIdentidade.find((m) => String(m.id_midia) === String(dados.id_midia_logo))
    : null;
  const logoUrl = logoMidia?.url_arquivo ? String(logoMidia.url_arquivo) : "";

  return {
    loading,
    saving,
    msg,
    msgKind,
    setMsg,
    onMsg,
    dados,
    dirty,
    completude,
    midiasIdentidade,
    lockedFields,
    postsBase,
    clearConfirmOpen,
    setClearConfirmOpen,
    flowKey,
    bumpFlow,
    hasManualEdits,
    hasBrand,
    conferir,
    logoUrl,
    loadIdentidade,
    loadMidiasIdentidade,
    onFieldChange,
    onDadosPatch,
    persistIdentidade,
    onLogoChange,
    onRemoveLogo,
    onSave,
    onDesfazer,
    clearCamposSemLogo,
    requestClearIdentidade,
    confirmClearIdentidade,
    onApplyResultado,
  };
}

"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import {
  authApiFetchWithToken,
  clearToken,
  fetchMe,
  formatAuthError,
} from "../../../lib/auth";
import {
  contaIniciais,
  formatarDataContaPtBr,
  montarBodyPatchConta,
} from "../../../lib/contaProfile";
import { getEmpresaAtivaId } from "../../../lib/empresaAtiva";
import { planoById } from "../../../lib/planosCatalog";
import {
  clearPlanoSimuladoLocal,
  loadPlanoSimuladoLocal,
} from "../../../lib/planoSimulado";

export default function ContaPage() {
  const router = useRouter();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState("");
  const [msgKind, setMsgKind] = useState("ok");
  const [usuarioMeta, setUsuarioMeta] = useState({ data_criacao: null });
  const [planoConta, setPlanoConta] = useState(null);
  const [form, setForm] = useState({
    nome: "",
    email: "",
    telefone: "",
  });

  useEffect(() => {
    let active = true;
    (async () => {
      const { ok, usuario } = await fetchMe();
      if (!active) return;
      if (!ok || !usuario) {
        clearToken();
        router.replace("/login");
        return;
      }
      setForm({
        nome: usuario.nome || "",
        email: usuario.email || "",
        telefone: usuario.telefone || "",
      });
      setUsuarioMeta({
        data_criacao: usuario.data_criacao ?? null,
      });

      const idEmpresa = getEmpresaAtivaId();
      const qs = idEmpresa ? `?id_empresa=${encodeURIComponent(idEmpresa)}` : "";
      const planoRes = await authApiFetchWithToken(`/empresas/plano-atual${qs}`);
      if (!active) return;
      const planoApi = planoRes.ok ? planoRes.json?.plano ?? null : null;
      if (planoApi?.nome) {
        clearPlanoSimuladoLocal();
        setPlanoConta({
          nome: planoApi.nome,
          valor_mensal: planoApi.valor_mensal,
        });
      } else {
        const local = loadPlanoSimuladoLocal();
        if (local) {
          const cat = planoById(local.plano_id);
          setPlanoConta({
            nome: local.nome || cat?.nome || local.plano_id,
            valor_mensal: cat?.precoNumero ?? null,
          });
        } else {
          setPlanoConta(null);
        }
      }
      setLoading(false);
    })();
    return () => {
      active = false;
    };
  }, [router]);

  const dataContaLabel = useMemo(
    () => formatarDataContaPtBr(usuarioMeta.data_criacao),
    [usuarioMeta.data_criacao],
  );

  async function onSubmit(event) {
    event.preventDefault();
    const prep = montarBodyPatchConta({
      nome: form.nome,
      email: form.email,
      telefone: form.telefone,
    });
    if (!prep.ok) {
      setMsg(prep.message);
      setMsgKind("err");
      return;
    }
    const { body } = prep;
    setSaving(true);
    setMsg("Salvando...");
    setMsgKind("ok");
    try {
      const result = await authApiFetchWithToken("/auth/me", {
        method: "PATCH",
        body: JSON.stringify(body),
      });
      if (!result.ok || result.networkError) {
        if (result.status === 401) {
          clearToken();
          router.replace("/login");
          return;
        }
        setMsg(
          result.networkError?.message ||
            formatAuthError(result.json) ||
            "Não foi possível salvar seus dados.",
        );
        setMsgKind("err");
        return;
      }
      const usuario = result.json?.usuario;
      if (usuario) {
        setForm({
          nome: usuario.nome || "",
          email: usuario.email || "",
          telefone: usuario.telefone || "",
        });
        setUsuarioMeta((prev) => ({
          data_criacao: usuario.data_criacao ?? prev.data_criacao,
        }));
      }
      setMsg("Dados salvos com sucesso.");
      setMsgKind("ok");
    } finally {
      setSaving(false);
    }
  }

  if (loading) {
    return (
      <main className="space-y-6" aria-busy="true">
        <div className="rounded-3xl border border-border bg-surface p-6 sm:p-8">
          <div className="h-8 w-48 animate-pulse rounded-lg bg-muted" aria-hidden />
          <div className="mt-3 h-4 w-80 max-w-full animate-pulse rounded-md bg-muted/80" aria-hidden />
        </div>
        <div className="space-y-4 rounded-3xl border border-border bg-surface p-6 sm:p-8">
          <div className="h-12 w-full animate-pulse rounded-xl bg-muted/70" aria-hidden />
          <div className="h-12 w-full animate-pulse rounded-xl bg-muted/70" aria-hidden />
          <div className="h-12 w-full animate-pulse rounded-xl bg-muted/70" aria-hidden />
          <p className="pt-2 text-sm text-muted-foreground">Carregando seus dados…</p>
        </div>
      </main>
    );
  }

  const initials = contaIniciais(form.nome, form.email);
  const inputClass =
    "min-h-12 w-full rounded-xl border border-border bg-surface-elevated px-4 text-[15px] text-foreground outline-none transition-[border-color,box-shadow] placeholder:text-muted-foreground/70 hover:border-foreground/25 focus:border-accent focus:ring-4 focus:ring-accent/20";
  const labelClass = "mb-1.5 block text-sm font-medium text-foreground";

  return (
    <main className="space-y-6">
      <section className="relative overflow-hidden rounded-3xl border border-border bg-surface p-6 sm:p-8">
        <div
          className="pointer-events-none absolute -right-24 -top-24 h-64 w-64 rounded-full bg-accent/15 blur-3xl"
          aria-hidden
        />
        <div className="relative flex flex-col gap-6 lg:flex-row lg:items-center lg:justify-between">
          <div className="min-w-0">
            <p className="text-xs font-semibold uppercase tracking-[0.14em] text-accent">Painel</p>
            <h1 className="mt-2 font-[family-name:var(--font-display)] text-3xl font-bold tracking-tight text-foreground sm:text-4xl">
              Sua conta
            </h1>
            <p className="mt-3 max-w-xl text-[15px] leading-relaxed text-muted-foreground">
              Nome, e-mail e telefone usados no painel e nas comunicações. Alterar o e-mail também
              atualiza o login no sistema de autenticação.
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-4 rounded-2xl border border-border bg-background/60 px-5 py-4 backdrop-blur">
            <div
              className="flex h-14 w-14 items-center justify-center rounded-full bg-gradient-to-br from-accent to-emerald-700 text-base font-bold text-white shadow-lg shadow-accent/25"
              aria-hidden
            >
              {initials}
            </div>
            <div className="min-w-0 text-sm">
              <p className="truncate text-base font-semibold text-foreground">{form.nome.trim() || "—"}</p>
              <p className="truncate text-muted-foreground">{form.email || "—"}</p>
              {dataContaLabel ? (
                <p className="mt-1 text-xs text-muted-foreground">Conta desde {dataContaLabel}</p>
              ) : null}
            </div>
          </div>
        </div>
      </section>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)] lg:items-start">
        <section className="rounded-3xl border border-border bg-surface p-6 sm:p-8">
          <h2 className="font-[family-name:var(--font-display)] text-xl font-semibold text-foreground">
            Dados pessoais
          </h2>
          <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">
            O telefone deve ser o mesmo do WhatsApp — é assim que o TumaIA reconhece você no bot.
          </p>

          <form className="mt-6 space-y-5" onSubmit={onSubmit}>
            <div>
              <label className={labelClass} htmlFor="contaNome">
                Nome completo
              </label>
              <input
                id="contaNome"
                type="text"
                autoComplete="name"
                value={form.nome}
                onChange={(e) => setForm((s) => ({ ...s, nome: e.target.value }))}
                className={inputClass}
                maxLength={150}
              />
            </div>

            <div className="grid gap-5 md:grid-cols-2">
              <div>
                <label className={labelClass} htmlFor="contaEmail">
                  E-mail
                </label>
                <input
                  id="contaEmail"
                  type="email"
                  autoComplete="email"
                  value={form.email}
                  onChange={(e) => setForm((s) => ({ ...s, email: e.target.value }))}
                  className={inputClass}
                />
              </div>

              <div>
                <label className={labelClass} htmlFor="contaTelefone">
                  Telefone (WhatsApp)
                </label>
                <input
                  id="contaTelefone"
                  type="tel"
                  autoComplete="tel"
                  required
                  value={form.telefone}
                  onChange={(e) =>
                    setForm((s) => ({ ...s, telefone: e.target.value.slice(0, 20) }))
                  }
                  className={inputClass}
                  placeholder="Ex.: (11) 99999-9999"
                  maxLength={20}
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-4 pt-2">
              <button
                type="submit"
                disabled={saving}
                className="inline-flex min-h-12 items-center justify-center rounded-full bg-accent px-7 text-[15px] font-bold text-[#06120c] shadow-[0_10px_24px_-12px] shadow-accent/80 transition duration-200 ease-out disabled:opacity-60 enabled:hover:-translate-y-0.5 enabled:hover:shadow-[0_14px_28px_-12px] enabled:active:scale-[0.98]"
              >
                {saving ? "Salvando…" : "Salvar alterações"}
              </button>
            </div>
          </form>

          {msg ? (
            <p
              className={`mt-5 rounded-xl border px-4 py-3 text-sm ${
                msgKind === "err"
                  ? "border-red-300 bg-red-50 font-medium text-red-900 dark:border-red-500/35 dark:bg-red-950/40 dark:font-normal dark:text-red-100"
                  : "border-accent/30 bg-accent-muted text-foreground"
              }`}
              role={msgKind === "err" ? "alert" : "status"}
            >
              {msg}
            </p>
          ) : null}
        </section>

        <section className="rounded-3xl border border-border bg-surface p-6 sm:p-8">
          <h2 className="font-[family-name:var(--font-display)] text-xl font-semibold text-foreground">
            Plano da conta
          </h2>
          {planoConta ? (
            <Link
              href="/painel/conta/plano"
              className="mt-4 block rounded-2xl border border-accent/25 bg-accent-muted/40 px-4 py-4 transition hover:border-accent/50 hover:bg-accent-muted/60"
            >
              <p className="text-xs font-semibold uppercase tracking-[0.12em] text-accent">Ativo</p>
              <p className="mt-1 text-2xl font-bold text-foreground">Plano {planoConta.nome}</p>
              {planoConta.valor_mensal != null ? (
                <p className="mt-1 text-sm text-muted-foreground">
                  R${" "}
                  {Number(planoConta.valor_mensal).toLocaleString("pt-BR", {
                    minimumFractionDigits: 2,
                    maximumFractionDigits: 2,
                  })}
                  /mês
                </p>
              ) : null}
              <p className="mt-3 text-sm font-medium text-accent">Detalhes</p>
            </Link>
          ) : (
            <div className="mt-4">
              <p className="text-sm leading-relaxed text-muted-foreground">
                Nenhum plano vinculado a esta conta.
              </p>
              <Link
                href="/#planos"
                className="mt-4 inline-flex min-h-10 items-center rounded-full bg-accent px-5 text-sm font-bold text-[#06120c]"
              >
                Escolher plano
              </Link>
            </div>
          )}
        </section>
      </div>
    </main>
  );
}

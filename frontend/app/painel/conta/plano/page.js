"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { authApiFetchWithToken, clearToken, fetchMe } from "../../../../lib/auth";
import { getEmpresaAtivaId } from "../../../../lib/empresaAtiva";
import { planoById } from "../../../../lib/planosCatalog";
import {
  clearPlanoSimuladoLocal,
  loadPlanoSimuladoLocal,
} from "../../../../lib/planoSimulado";

function formatMoney(value) {
  if (value == null || Number.isNaN(Number(value))) return null;
  return Number(value).toLocaleString("pt-BR", {
    style: "currency",
    currency: "BRL",
  });
}

function formatDia(iso) {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleDateString("pt-BR", {
    day: "2-digit",
    month: "long",
    year: "numeric",
  });
}

function diasRestantes(fimIso) {
  if (!fimIso) return null;
  const fim = Date.parse(fimIso);
  if (Number.isNaN(fim)) return null;
  const ms = fim - Date.now();
  return Math.max(0, Math.ceil(ms / (24 * 60 * 60 * 1000)));
}

function UsoBar({ label, usado, limite }) {
  const lim = Number(limite) || 0;
  const use = Math.max(0, Number(usado) || 0);
  const pct = lim > 0 ? Math.min(100, Math.round((use / lim) * 100)) : 0;
  return (
    <div className="rounded-2xl border border-border bg-background/50 px-4 py-4">
      <div className="flex items-baseline justify-between gap-3">
        <p className="text-sm font-medium text-foreground">{label}</p>
        <p className="text-sm tabular-nums text-muted-foreground">
          <span className="font-semibold text-foreground">{use}</span>
          {lim > 0 ? ` / ${lim}` : ""}
        </p>
      </div>
      <div className="mt-3 h-2 overflow-hidden rounded-full bg-muted">
        <div
          className="h-full rounded-full bg-accent transition-[width] duration-500"
          style={{ width: `${pct}%` }}
          aria-hidden
        />
      </div>
      <p className="mt-2 text-xs text-muted-foreground">{pct}% do limite do ciclo</p>
    </div>
  );
}

export default function ContaPlanoPage() {
  const router = useRouter();
  const [loading, setLoading] = useState(true);
  const [plano, setPlano] = useState(null);
  const [uso, setUso] = useState({ empresas: 0, midias: 0, membros: 0 });

  useEffect(() => {
    let active = true;
    (async () => {
      const { ok } = await fetchMe();
      if (!active) return;
      if (!ok) {
        clearToken();
        router.replace("/login");
        return;
      }

      const idEmpresa = getEmpresaAtivaId();
      const qs = idEmpresa ? `?id_empresa=${encodeURIComponent(idEmpresa)}` : "";
      const [planoRes, minhasRes] = await Promise.all([
        authApiFetchWithToken(`/empresas/plano-atual${qs}`),
        authApiFetchWithToken("/empresas/minhas"),
      ]);
      if (!active) return;

      const empresas = Array.isArray(minhasRes.json?.empresas) ? minhasRes.json.empresas : [];
      const empresasCount = empresas.length;
      let midiasCount = 0;
      let membrosCount = 0;
      const empId = idEmpresa || empresas[0]?.empresa?.id_empresa || null;
      if (empId) {
        const [midiasRes, membrosRes] = await Promise.all([
          authApiFetchWithToken(`/empresas/${empId}/midias`),
          authApiFetchWithToken(`/empresas/${empId}/membros`),
        ]);
        if (!active) return;
        const midias = midiasRes.json?.midias || midiasRes.json || [];
        midiasCount = Array.isArray(midias) ? midias.length : 0;
        const membros = membrosRes.json?.membros || membrosRes.json || [];
        membrosCount = Array.isArray(membros) ? membros.length : 0;
      }

      const planoApi = planoRes.ok ? planoRes.json?.plano ?? null : null;
      if (planoApi?.nome) {
        clearPlanoSimuladoLocal();
        setPlano({
          nome: planoApi.nome,
          valor_mensal: planoApi.valor_mensal,
          data_fim: planoApi.data_fim || null,
          data_inicio: null,
          limite_posts_mes: planoApi.limite_posts_mes,
          limite_contas: planoApi.limite_contas,
          limite_usuarios: planoApi.limite_usuarios,
        });
      } else {
        const local = loadPlanoSimuladoLocal();
        if (local) {
          const cat = planoById(local.plano_id);
          const inicio = local.aceito_em || new Date().toISOString();
          const fim = new Date(Date.parse(inicio) + 30 * 24 * 60 * 60 * 1000).toISOString();
          setPlano({
            nome: local.nome || cat?.nome || local.plano_id,
            valor_mensal: cat?.precoNumero ?? null,
            data_inicio: inicio,
            data_fim: fim,
            limite_posts_mes: local.plano_id === "pro" ? 100 : local.plano_id === "plus" ? 50 : 30,
            limite_contas: local.plano_id === "pro" ? 10 : local.plano_id === "plus" ? 3 : 1,
            limite_usuarios: local.plano_id === "pro" ? 10 : local.plano_id === "plus" ? 3 : 1,
          });
        } else {
          setPlano(null);
        }
      }

      setUso({ empresas: empresasCount, midias: midiasCount, membros: membrosCount });
      setLoading(false);
    })();
    return () => {
      active = false;
    };
  }, [router]);

  const resumo = useMemo(() => {
    if (!plano) return null;
    return {
      restantes: diasRestantes(plano.data_fim),
      inicioLabel: formatDia(plano.data_inicio),
      fimLabel: formatDia(plano.data_fim),
    };
  }, [plano]);

  if (loading) {
    return (
      <main className="space-y-6" aria-busy="true">
        <div className="h-10 w-56 animate-pulse rounded-lg bg-muted" />
        <div className="h-40 animate-pulse rounded-3xl bg-muted/70" />
        <div className="grid gap-4 sm:grid-cols-3">
          <div className="h-28 animate-pulse rounded-2xl bg-muted/60" />
          <div className="h-28 animate-pulse rounded-2xl bg-muted/60" />
          <div className="h-28 animate-pulse rounded-2xl bg-muted/60" />
        </div>
      </main>
    );
  }

  if (!plano) {
    return (
      <main className="space-y-6">
        <div>
          <Link
            href="/painel/conta"
            className="text-sm font-medium text-accent underline-offset-2 hover:underline"
          >
            ← Voltar para Conta
          </Link>
          <h1 className="mt-3 font-[family-name:var(--font-display)] text-3xl font-bold tracking-tight text-foreground">
            Seu plano
          </h1>
          <p className="mt-2 max-w-xl text-sm text-muted-foreground">
            Você ainda não tem um plano vinculado a esta conta.
          </p>
        </div>
        <Link
          href="/#planos"
          className="inline-flex min-h-11 items-center rounded-full bg-accent px-5 text-sm font-bold text-[#06120c]"
        >
          Ver planos
        </Link>
      </main>
    );
  }

  return (
    <main className="space-y-6">
      <div>
        <Link
          href="/painel/conta"
          className="text-sm font-medium text-accent underline-offset-2 hover:underline"
        >
          ← Voltar para Conta
        </Link>
        <div className="mt-3 flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.14em] text-accent">Status do plano</p>
            <h1 className="mt-2 font-[family-name:var(--font-display)] text-3xl font-bold tracking-tight text-foreground">
              Plano {plano.nome}
            </h1>
            <p className="mt-2 text-sm text-muted-foreground">
              Ciclo atual, dias restantes e uso dos limites.
            </p>
          </div>
          <span className="rounded-full bg-accent/15 px-3 py-1 text-xs font-bold text-accent ring-1 ring-accent/30">
            Ativo
          </span>
        </div>
      </div>

      <section className="grid gap-4 sm:grid-cols-3">
        <div className="rounded-3xl border border-border bg-surface p-5">
          <p className="text-xs font-semibold uppercase tracking-[0.12em] text-muted-foreground">Valor</p>
          <p className="mt-2 text-2xl font-bold text-foreground">
            {formatMoney(plano.valor_mensal) || "—"}
            <span className="text-sm font-medium text-muted-foreground">/mês</span>
          </p>
        </div>
        <div className="rounded-3xl border border-border bg-surface p-5">
          <p className="text-xs font-semibold uppercase tracking-[0.12em] text-muted-foreground">Ciclo</p>
          <p className="mt-2 text-sm leading-relaxed text-foreground">
            {resumo.inicioLabel && resumo.fimLabel
              ? `${resumo.inicioLabel} → ${resumo.fimLabel}`
              : resumo.fimLabel
                ? `Até ${resumo.fimLabel}`
                : "Ciclo mensal"}
          </p>
        </div>
        <div className="rounded-3xl border border-border bg-surface p-5">
          <p className="text-xs font-semibold uppercase tracking-[0.12em] text-muted-foreground">Dias restantes</p>
          <p className="mt-2 text-2xl font-bold tabular-nums text-foreground">
            {resumo.restantes != null ? resumo.restantes : "—"}
          </p>
        </div>
      </section>

      <section className="rounded-3xl border border-border bg-surface p-6 sm:p-8">
        <h2 className="font-[family-name:var(--font-display)] text-xl font-semibold text-foreground">
          Uso neste ciclo
        </h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Mídias, empresas e membros vinculados à conta.
        </p>
        <div className="mt-5 grid gap-4 sm:grid-cols-3">
          <UsoBar label="Mídias / artes" usado={uso.midias} limite={plano.limite_posts_mes} />
          <UsoBar label="Empresas" usado={uso.empresas} limite={plano.limite_contas} />
          <UsoBar label="Membros" usado={uso.membros} limite={plano.limite_usuarios} />
        </div>
      </section>

      <div className="flex flex-wrap gap-3">
        <Link
          href="/#planos"
          className="inline-flex min-h-11 items-center rounded-full border border-border bg-surface px-5 text-sm font-semibold text-foreground hover:border-foreground/25"
        >
          Ver outros planos
        </Link>
      </div>
    </main>
  );
}

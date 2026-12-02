"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { authApiFetchWithToken } from "../../../../lib/auth";
import { toUserMessage } from "../../../../lib/userMessages";
import PlataformaPeriodFilter, {
  plataformaRangeQuery,
} from "../PlataformaPeriodFilter";

function KpiCard({ label, value, hint }) {
  return (
    <article className="rounded-xl border border-border bg-surface p-4">
      <p className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">{label}</p>
      <p className="mt-1 text-2xl font-semibold tabular-nums text-foreground">{value}</p>
      {hint ? <p className="mt-1 text-xs text-muted-foreground">{hint}</p> : null}
    </article>
  );
}

function formatInt(n) {
  return Number(n || 0).toLocaleString("pt-BR");
}

function formatDate(iso) {
  if (!iso) return "—";
  try {
    return new Date(iso).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" });
  } catch {
    return "—";
  }
}

function SegmentDonut({ segments }) {
  const total = segments.reduce((s, x) => s + (Number(x.total) || 0), 0) || 1;
  const colors = ["#0f172a", "#334155", "#64748b", "#94a3b8", "#cbd5e1", "#e2e8f0"];
  let acc = 0;
  const stops = segments.slice(0, 6).map((s, i) => {
    const start = (acc / total) * 100;
    acc += Number(s.total) || 0;
    const end = (acc / total) * 100;
    return `${colors[i % colors.length]} ${start}% ${end}%`;
  });
  return (
    <div className="flex flex-wrap items-center gap-4">
      <div
        className="h-28 w-28 shrink-0 rounded-full"
        style={{ background: `conic-gradient(${stops.join(", ")})` }}
        aria-hidden
      />
      <ul className="space-y-1 text-sm">
        {segments.slice(0, 6).map((s, i) => (
          <li key={s.segmento} className="flex items-center gap-2">
            <span
              className="inline-block h-2.5 w-2.5 rounded-full"
              style={{ background: colors[i % colors.length] }}
            />
            <span className="text-foreground">{s.segmento}</span>
            <span className="tabular-nums text-muted-foreground">{formatInt(s.total)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export default function TumaCoreDashboardPage() {
  const [period, setPeriod] = useState(7);
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    const qs = plataformaRangeQuery({ period, from, to });
    const r = await authApiFetchWithToken(`/plataforma/dashboard?${qs}`);
    if (!r.ok) {
      setData(null);
      console.error("tumacore.load:", r.status, r.json); setError(toUserMessage(r.json?.error || r.networkError || "Falha ao carregar.", "generic"));
      setLoading(false);
      return;
    }
    setData(r.json);
    setLoading(false);
  }, [period, from, to]);

  useEffect(() => {
    load();
  }, [load]);

  const kpis = data?.kpis || {};
  const empresas = Array.isArray(data?.empresas) ? data.empresas : [];
  const segmentos = Array.isArray(data?.por_segmento) ? data.por_segmento : [];
  const evolucao = Array.isArray(data?.evolucao) ? data.evolucao : [];
  const fluxo = data?.fluxo || {};

  const maxEvo = useMemo(() => {
    let m = 1;
    for (const t of evolucao) {
      m = Math.max(
        m,
        Number(t.mensagens_usuario) || 0,
        Number(t.mensagens_assistente) || 0,
        Number(t.midias) || 0,
      );
    }
    return m;
  }, [evolucao]);

  const maxFluxo = Math.max(
    1,
    Number(fluxo.mensagens_usuario) || 0,
    Number(fluxo.mensagens_assistente) || 0,
    Number(fluxo.midias) || 0,
    Number(fluxo.conversas) || 0,
  );

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-foreground">Dashboard</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Visão da plataforma
            {data?.range?.label ? ` · ${data.range.label}` : ""}.
          </p>
        </div>
        <PlataformaPeriodFilter
          period={period}
          from={from}
          to={to}
          onChange={(next) => {
            setPeriod(next.period);
            setFrom(next.from);
            setTo(next.to);
          }}
        />
      </header>

      {error ? (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          {error}
        </div>
      ) : null}

      {loading && !data ? (
        <p className="text-sm text-muted-foreground">Carregando indicadores…</p>
      ) : null}

      {data ? (
        <>
          <section className="grid grid-cols-2 gap-3 md:grid-cols-4" aria-label="Indicadores">
            <KpiCard
              label="Empresas"
              value={formatInt(kpis.empresas_total)}
              hint={`${formatInt(kpis.empresas_ativas)} ativas`}
            />
            <KpiCard label="Usuários" value={formatInt(kpis.usuarios_total)} hint="cadastrados" />
            <KpiCard
              label="Msgs usuário"
              value={formatInt(kpis.mensagens_usuario_periodo)}
              hint={`${formatInt(kpis.conversas_periodo)} conversas`}
            />
            <KpiCard
              label="Mídias"
              value={formatInt(kpis.midias_total)}
              hint={`${formatInt(kpis.midias_periodo)} novas no período`}
            />
          </section>

          <div className="grid gap-4 lg:grid-cols-2">
            <section className="rounded-xl border border-border bg-surface p-4">
              <h2 className="text-sm font-semibold text-foreground">Evolução</h2>
              <p className="text-xs text-muted-foreground">
                Msgs user · assistente · mídias por dia
              </p>
              <div className="mt-4 flex h-40 items-end gap-1 overflow-x-auto">
                {evolucao.map((t) => {
                  const hU = Math.round(((Number(t.mensagens_usuario) || 0) / maxEvo) * 100);
                  const hA = Math.round(((Number(t.mensagens_assistente) || 0) / maxEvo) * 100);
                  const hM = Math.round(((Number(t.midias) || 0) / maxEvo) * 100);
                  return (
                    <div
                      key={t.day}
                      className="flex min-w-[26px] flex-1 flex-col items-center justify-end gap-0.5"
                      title={`${t.day}: user ${t.mensagens_usuario}, asst ${t.mensagens_assistente}, midias ${t.midias}`}
                    >
                      <div className="flex h-32 w-full items-end justify-center gap-0.5">
                        <div
                          className="w-1.5 rounded-t bg-foreground/80"
                          style={{ height: `${Math.max(hU, t.mensagens_usuario ? 4 : 0)}%` }}
                        />
                        <div
                          className="w-1.5 rounded-t bg-slate-400"
                          style={{ height: `${Math.max(hA, t.mensagens_assistente ? 4 : 0)}%` }}
                        />
                        <div
                          className="w-1.5 rounded-t bg-accent"
                          style={{ height: `${Math.max(hM, t.midias ? 4 : 0)}%` }}
                        />
                      </div>
                      <span className="text-[9px] text-muted-foreground">
                        {String(t.day).slice(8)}
                      </span>
                    </div>
                  );
                })}
              </div>
            </section>

            <section className="rounded-xl border border-border bg-surface p-4">
              <h2 className="text-sm font-semibold text-foreground">Fluxo no período</h2>
              <p className="text-xs text-muted-foreground">Volume relativo (não é falha/crédito)</p>
              <ul className="mt-4 space-y-3">
                {[
                  { label: "Mensagens usuário", value: fluxo.mensagens_usuario },
                  { label: "Mensagens assistente", value: fluxo.mensagens_assistente },
                  { label: "Mídias novas", value: fluxo.midias },
                  { label: "Conversas", value: fluxo.conversas },
                ].map((row) => {
                  const pct = Math.round(((Number(row.value) || 0) / maxFluxo) * 100);
                  return (
                    <li key={row.label}>
                      <div className="mb-1 flex justify-between text-xs">
                        <span>{row.label}</span>
                        <span className="tabular-nums font-medium">{formatInt(row.value)}</span>
                      </div>
                      <div className="h-2 overflow-hidden rounded-full bg-muted">
                        <div
                          className="h-full rounded-full bg-foreground/70"
                          style={{ width: `${Math.max(pct, row.value ? 4 : 0)}%` }}
                        />
                      </div>
                    </li>
                  );
                })}
              </ul>
            </section>
          </div>

          {segmentos.length > 0 ? (
            <section className="rounded-xl border border-border bg-surface p-4">
              <h2 className="mb-3 text-sm font-semibold text-foreground">Por segmento</h2>
              <SegmentDonut segments={segmentos} />
            </section>
          ) : null}

          <section className="overflow-hidden rounded-xl border border-border bg-surface">
            <div className="border-b border-border px-4 py-3">
              <h2 className="text-sm font-semibold text-foreground">Empresas</h2>
              <p className="text-xs text-muted-foreground">
                Ordenadas por conversas · {formatInt(kpis.empresas_com_chat_periodo)} com chat ·{" "}
                <Link href="/painel/tumacore/clientes" className="underline underline-offset-2">
                  ver gestão
                </Link>
              </p>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[720px] text-left text-sm">
                <thead className="bg-muted/40 text-xs uppercase tracking-wide text-muted-foreground">
                  <tr>
                    <th className="px-4 py-2 font-medium">Empresa</th>
                    <th className="px-4 py-2 font-medium">Segmento</th>
                    <th className="px-4 py-2 font-medium">Status</th>
                    <th className="px-4 py-2 font-medium">Membros</th>
                    <th className="px-4 py-2 font-medium">Conversas</th>
                    <th className="px-4 py-2 font-medium">Mídias</th>
                    <th className="px-4 py-2 font-medium">Última atividade</th>
                  </tr>
                </thead>
                <tbody>
                  {empresas.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="px-4 py-6 text-muted-foreground">
                        Nenhuma empresa cadastrada.
                      </td>
                    </tr>
                  ) : (
                    empresas.map((e) => (
                      <tr key={e.id_empresa} className="border-t border-border">
                        <td className="px-4 py-2.5 font-medium text-foreground">
                          <Link
                            href="/painel/tumacore/clientes"
                            className="hover:underline"
                            onClick={() => {
                              try {
                                sessionStorage.setItem("tumacore-cliente-focus", e.id_empresa);
                              } catch {
                                /* ignore */
                              }
                            }}
                          >
                            {e.nome_fantasia}
                          </Link>
                        </td>
                        <td className="px-4 py-2.5 text-muted-foreground">{e.segmento}</td>
                        <td className="px-4 py-2.5">
                          <span
                            className={`inline-flex rounded-full px-2 py-0.5 text-xs font-medium ${
                              e.ativo
                                ? "bg-emerald-500/15 text-emerald-800"
                                : "bg-muted text-muted-foreground"
                            }`}
                          >
                            {e.ativo ? "Ativa" : "Inativa"}
                          </span>
                        </td>
                        <td className="px-4 py-2.5 tabular-nums">{formatInt(e.membros)}</td>
                        <td className="px-4 py-2.5 tabular-nums">
                          {formatInt(e.conversas_periodo)}
                        </td>
                        <td className="px-4 py-2.5 tabular-nums">{formatInt(e.midias_periodo)}</td>
                        <td className="px-4 py-2.5 text-xs text-muted-foreground">
                          {formatDate(e.ultima_atividade)}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </section>
        </>
      ) : null}
    </div>
  );
}

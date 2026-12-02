"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useMemo, useState } from "react";
import {
  authApiFetchWithToken,
  formatAuthError,
  hasValidSession,
} from "../../lib/auth";
import { getEmpresaAtivaId } from "../../lib/empresaAtiva";
import { planoById, normalizePlanoId } from "../../lib/planosCatalog";
import { savePlanoSimuladoLocal } from "../../lib/planoSimulado";
import { toUserMessage } from "../../lib/userMessages";

function PagamentoForm() {
  const router = useRouter();
  const params = useSearchParams();
  const planoId = normalizePlanoId(params.get("plano"));
  const plano = useMemo(() => (planoId ? planoById(planoId) : null), [planoId]);

  const [checkingSession, setCheckingSession] = useState(true);
  const [logged, setLogged] = useState(false);
  const [nomeCartao, setNomeCartao] = useState("");
  const [numero, setNumero] = useState("");
  const [validade, setValidade] = useState("");
  const [cvv, setCvv] = useState("");
  const [loading, setLoading] = useState(false);
  const [msg, setMsg] = useState("");
  const [msgKind, setMsgKind] = useState("ok");

  useEffect(() => {
    let active = true;
    hasValidSession().then((ok) => {
      if (!active) return;
      setLogged(ok);
      setCheckingSession(false);
      if (!ok && planoId) {
        router.replace(`/cadastro?plano=${encodeURIComponent(planoId)}`);
      } else if (!ok) {
        router.replace("/cadastro");
      }
    });
    return () => {
      active = false;
    };
  }, [router, planoId]);

  function formatNumero(value) {
    return value
      .replace(/\D/g, "")
      .slice(0, 16)
      .replace(/(\d{4})(?=\d)/g, "$1 ")
      .trim();
  }

  function formatValidade(value) {
    const digits = value.replace(/\D/g, "").slice(0, 4);
    if (digits.length <= 2) return digits;
    return `${digits.slice(0, 2)}/${digits.slice(2)}`;
  }

  async function onConfirm(event) {
    event.preventDefault();
    if (!planoId || !plano) {
      setMsg("Escolha um plano na página inicial.");
      setMsgKind("err");
      return;
    }

    setLoading(true);
    setMsg("Confirmando pagamento…");
    setMsgKind("ok");
    try {
      const idEmpresa = getEmpresaAtivaId();
      const result = await authApiFetchWithToken("/empresas/plano-simulado", {
        method: "POST",
        body: JSON.stringify({
          plano: planoId,
          ...(idEmpresa ? { id_empresa: idEmpresa } : {}),
        }),
      });
      if (!result.ok || result.networkError) {
        if (result.status === 401) {
          router.replace(`/login?plano=${encodeURIComponent(planoId)}`);
          return;
        }
        console.error("pagamento:", result.networkError || result.json);
        setMsg(
          toUserMessage(
            result.networkError || formatAuthError(result.json) || "Não foi possível ativar o plano agora.",
            "generic",
          ),
        );
        setMsgKind("err");
        return;
      }

      savePlanoSimuladoLocal(planoId);
      setMsg(`Plano ${plano.nome} ativado. Abrindo sua conta…`);
      setMsgKind("ok");
      window.setTimeout(() => {
        router.push("/painel/conta");
      }, 700);
    } catch (err) {
      console.error("pagamento:", err);
      setMsg(toUserMessage(err, "generic"));
      setMsgKind("err");
    } finally {
      setLoading(false);
    }
  }

  if (checkingSession) {
    return (
      <main className="mx-auto flex min-h-[70vh] w-full max-w-lg items-center justify-center px-4">
        <p className="text-sm text-slate-600">Verificando sessão…</p>
      </main>
    );
  }

  if (!logged) {
    return null;
  }

  if (!plano) {
    return (
      <main className="mx-auto flex min-h-[70vh] w-full max-w-lg flex-col items-center justify-center gap-4 px-4 text-center">
        <h1 className="text-2xl font-semibold text-slate-900">Escolha um plano</h1>
        <p className="text-sm text-slate-600">Volte à página inicial e selecione Basic, Plus ou Pro.</p>
        <Link href="/#planos" className="rounded-full bg-emerald-700 px-5 py-2.5 text-sm font-semibold text-white">
          Ver planos
        </Link>
      </main>
    );
  }

  const inputClass =
    "min-h-11 w-full rounded-xl border border-slate-200 bg-white px-3.5 text-[15px] text-slate-900 outline-none transition focus:border-emerald-600 focus:ring-4 focus:ring-emerald-600/15";

  return (
    <main className="mx-auto w-full max-w-lg px-4 py-10 sm:py-14">
      <p className="text-xs font-semibold uppercase tracking-[0.14em] text-emerald-700">Checkout</p>
      <h1 className="mt-2 text-3xl font-bold tracking-tight text-slate-900">Pagamento</h1>
      <p className="mt-2 text-sm leading-relaxed text-slate-600">
        Confirme o plano para vinculá-lo à sua conta. Os dados do cartão são opcionais.
      </p>

      <section className="mt-6 rounded-2xl border border-slate-200 bg-slate-50 p-5">
        <p className="text-sm text-slate-500">Plano escolhido</p>
        <div className="mt-1 flex items-end justify-between gap-3">
          <div>
            <h2 className="text-xl font-semibold text-slate-900">{plano.nome}</h2>
            <p className="mt-1 text-sm text-slate-600">{plano.texto}</p>
          </div>
          <p className="shrink-0 text-lg font-bold text-slate-900">
            {plano.preco}
            <span className="text-sm font-medium text-slate-500">/mês</span>
          </p>
        </div>
        <ul className="mt-3 space-y-1 text-sm text-slate-700">
          {plano.destaques.map((d) => (
            <li key={d}>• {d}</li>
          ))}
        </ul>
      </section>

      <form className="mt-6 space-y-4" onSubmit={onConfirm}>
        <div>
          <label className="mb-1.5 block text-sm font-medium text-slate-800" htmlFor="nomeCartao">
            Nome no cartão
          </label>
          <input
            id="nomeCartao"
            className={inputClass}
            value={nomeCartao}
            onChange={(e) => setNomeCartao(e.target.value)}
            autoComplete="cc-name"
            placeholder="Como está no cartão"
          />
        </div>
        <div>
          <label className="mb-1.5 block text-sm font-medium text-slate-800" htmlFor="numero">
            Número do cartão
          </label>
          <input
            id="numero"
            className={inputClass}
            value={numero}
            onChange={(e) => setNumero(formatNumero(e.target.value))}
            inputMode="numeric"
            autoComplete="cc-number"
            placeholder="ACCT-000003"
          />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="mb-1.5 block text-sm font-medium text-slate-800" htmlFor="validade">
              Validade
            </label>
            <input
              id="validade"
              className={inputClass}
              value={validade}
              onChange={(e) => setValidade(formatValidade(e.target.value))}
              inputMode="numeric"
              autoComplete="cc-exp"
              placeholder="MM/AA"
            />
          </div>
          <div>
            <label className="mb-1.5 block text-sm font-medium text-slate-800" htmlFor="cvv">
              CVV
            </label>
            <input
              id="cvv"
              className={inputClass}
              value={cvv}
              onChange={(e) => setCvv(e.target.value.replace(/\D/g, "").slice(0, 4))}
              inputMode="numeric"
              autoComplete="cc-csc"
              placeholder="123"
            />
          </div>
        </div>

        <button
          type="submit"
          disabled={loading}
          className="inline-flex min-h-12 w-full items-center justify-center rounded-full bg-emerald-700 px-6 text-[15px] font-bold text-white transition enabled:hover:bg-emerald-600 disabled:opacity-60"
        >
          {loading ? "Processando…" : `Confirmar plano ${plano.nome}`}
        </button>
      </form>

      {msg ? (
        <p
          className={`mt-4 rounded-xl border px-4 py-3 text-sm ${
            msgKind === "err"
              ? "border-red-200 bg-red-50 text-red-800"
              : "border-emerald-200 bg-emerald-50 text-emerald-900"
          }`}
          role={msgKind === "err" ? "alert" : "status"}
        >
          {msg}
        </p>
      ) : null}

      <p className="mt-6 text-center text-sm text-slate-500">
        <Link href="/#planos" className="font-medium text-emerald-700 underline-offset-2 hover:underline">
          Trocar de plano
        </Link>
      </p>
    </main>
  );
}

export default function PagamentoPage() {
  return (
    <Suspense
      fallback={
        <main className="mx-auto flex min-h-[70vh] items-center justify-center px-4">
          <p className="text-sm text-slate-600">Carregando checkout…</p>
        </main>
      }
    >
      <PagamentoForm />
    </Suspense>
  );
}

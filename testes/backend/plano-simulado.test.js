import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  ativarPlanoSimulado,
  normalizePlanoSlug,
} from "../../backend/src/modules/empresas/planoSimuladoService.js";

const USUARIO = "00000000-0000-4000-8000-000000000001";
const EMPRESA = "11111111-1111-4111-8111-111111111111";
const PLANO_PLUS = "33333333-3333-4333-8333-333333333333";
const AGORA = new Date("2026-12-01T12:00:00Z");

function fakeDb(tabelas) {
  const store = Object.fromEntries(
    Object.entries(tabelas).map(([k, rows]) => [k, rows.map((r) => ({ ...r }))]),
  );
  return {
    from(nome) {
      let rows = [...(store[nome] || [])];
      let filters = [];
      let pendingUpdate = null;
      let pendingInsert = null;
      const applyFilters = () => {
        let out = [...(store[nome] || [])];
        for (const f of filters) {
          if (f.type === "eq") out = out.filter((r) => r[f.col] === f.val);
          if (f.type === "ilike") {
            out = out.filter(
              (r) => String(r[f.col] || "").toLowerCase() === String(f.val || "").toLowerCase(),
            );
          }
        }
        return out;
      };
      const q = {
        select: () => q,
        eq: (col, val) => {
          filters.push({ type: "eq", col, val });
          return q;
        },
        ilike: (col, val) => {
          filters.push({ type: "ilike", col, val });
          return q;
        },
        order: () => q,
        update: (payload) => {
          pendingUpdate = payload;
          return q;
        },
        insert: (payload) => {
          pendingInsert = Array.isArray(payload) ? payload[0] : payload;
          return q;
        },
        maybeSingle: async () => {
          if (pendingInsert) {
            const row = { id_assinatura: "new-a1", ...pendingInsert };
            store[nome] = [...(store[nome] || []), row];
            pendingInsert = null;
            return { data: row, error: null };
          }
          rows = applyFilters();
          return { data: rows[0] ?? null, error: null };
        },
        then: (resolve) => {
          if (pendingUpdate) {
            const matched = applyFilters();
            for (const row of store[nome] || []) {
              if (matched.some((m) => m.id_assinatura === row.id_assinatura || m.id_plano === row.id_plano)) {
                Object.assign(row, pendingUpdate);
              }
            }
            // also match by filters eq on id_assinatura
            for (const f of filters) {
              if (f.type === "eq" && f.col === "id_assinatura") {
                for (const row of store[nome] || []) {
                  if (row.id_assinatura === f.val) Object.assign(row, pendingUpdate);
                }
              }
            }
            pendingUpdate = null;
            return resolve({ data: null, error: null });
          }
          if (pendingInsert) {
            const row = { id_assinatura: "new-a1", ...pendingInsert };
            store[nome] = [...(store[nome] || []), row];
            pendingInsert = null;
            return resolve({ data: [row], error: null });
          }
          return resolve({ data: applyFilters(), error: null });
        },
      };
      return q;
    },
  };
}

describe("normalizePlanoSlug", () => {
  it("aceita basic/plus/pro", () => {
    assert.equal(normalizePlanoSlug("Plus"), "plus");
    assert.equal(normalizePlanoSlug("x"), null);
  });
});

describe("ativarPlanoSimulado", () => {
  it("sem empresa devolve plano pendente", async () => {
    const db = fakeDb({
      usuario_empresa: [],
      usuario: [{ id_usuario: USUARIO, id_empresa_ultima: null }],
      plano: [
        {
          id_plano: PLANO_PLUS,
          nome: "Plus",
          descricao: "d",
          valor_mensal: 129.9,
          limite_posts_mes: 50,
          limite_contas: 3,
          limite_usuarios: 3,
          ativo: true,
        },
      ],
      assinatura_empresa: [],
    });
    const out = await ativarPlanoSimulado(db, {
      idUsuario: USUARIO,
      emailUsuario: "a@b.com",
      planoSlug: "plus",
      agora: AGORA,
    });
    assert.equal(out.ok, true);
    assert.equal(out.precisa_empresa, true);
    assert.equal(out.plano.nome, "Plus");
    assert.equal(out.plano.status, "pendente_empresa");
  });

  it("com empresa cria assinatura ativa", async () => {
    const db = fakeDb({
      usuario_empresa: [{ id: "m1", id_usuario: USUARIO, id_empresa: EMPRESA, ativo: true }],
      usuario: [{ id_usuario: USUARIO, id_empresa_ultima: EMPRESA }],
      plano: [
        {
          id_plano: PLANO_PLUS,
          nome: "Plus",
          descricao: "d",
          valor_mensal: 129.9,
          limite_posts_mes: 50,
          limite_contas: 3,
          limite_usuarios: 3,
          ativo: true,
        },
      ],
      assinatura_empresa: [],
    });
    const out = await ativarPlanoSimulado(db, {
      idUsuario: USUARIO,
      emailUsuario: "a@b.com",
      planoSlug: "plus",
      agora: AGORA,
    });
    assert.equal(out.ok, true);
    assert.equal(out.precisa_empresa, false);
    assert.equal(out.id_empresa, EMPRESA);
    assert.equal(out.plano.vigente, true);
    assert.equal(out.plano.nome, "Plus");
  });
});

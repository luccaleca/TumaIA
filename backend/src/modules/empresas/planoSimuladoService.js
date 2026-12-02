import { buscarPlanoAtual } from "./planoAtualService.js";

const NOMES_POR_SLUG = {
  basic: "Basic",
  plus: "Plus",
  pro: "Pro",
};

/**
 * @param {string} slug
 */
export function normalizePlanoSlug(slug) {
  const key = String(slug || "")
    .trim()
    .toLowerCase();
  return NOMES_POR_SLUG[key] ? key : null;
}

/**
 * Ativa um plano de forma simulada (sem gateway de pagamento).
 * Se o usuário tiver empresa, grava/atualiza `assinatura_empresa`.
 *
 * @param {import("@supabase/supabase-js").SupabaseClient} db
 * @param {{
 *   idUsuario: string,
 *   emailUsuario?: string | null,
 *   planoSlug: string,
 *   idEmpresaPreferida?: string | null,
 *   agora?: Date,
 * }} opts
 */
export async function ativarPlanoSimulado(db, opts) {
  const slug = normalizePlanoSlug(opts.planoSlug);
  if (!slug) {
    return { ok: false, status: 400, error: "Plano inválido. Use basic, plus ou pro." };
  }
  const nomePlano = NOMES_POR_SLUG[slug];
  const agora = opts.agora instanceof Date ? opts.agora : new Date();

  const { data: plano, error: ePlano } = await db
    .from("plano")
    .select("id_plano, nome, descricao, valor_mensal, limite_posts_mes, limite_contas, limite_usuarios")
    .ilike("nome", nomePlano)
    .eq("ativo", true)
    .maybeSingle();

  if (ePlano) {
    return { ok: false, status: 503, error: ePlano.message || "Falha ao buscar plano." };
  }
  if (!plano) {
    return {
      ok: false,
      status: 404,
      error: `Plano ${nomePlano} não cadastrado no banco. Rode o seed de planos.`,
    };
  }

  const atual = await buscarPlanoAtual(db, {
    idUsuario: opts.idUsuario,
    idEmpresaPreferida: opts.idEmpresaPreferida ?? null,
    agora,
  });

  const idEmpresa = atual.id_empresa;
  if (!idEmpresa) {
    return {
      ok: true,
      precisa_empresa: true,
      id_empresa: null,
      plano: {
        id_plano: plano.id_plano,
        slug,
        nome: plano.nome,
        descricao: plano.descricao,
        valor_mensal: plano.valor_mensal,
        limite_posts_mes: plano.limite_posts_mes,
        limite_contas: plano.limite_contas,
        limite_usuarios: plano.limite_usuarios,
        status: "pendente_empresa",
        vigente: false,
      },
      message: "Plano reservado. Crie uma empresa no painel para ativar a assinatura.",
    };
  }

  const emailAssinatura = String(opts.emailUsuario || "").trim() || "simulado@tumaia.local";
  const dataFim = new Date(agora.getTime() + 30 * 24 * 60 * 60 * 1000).toISOString();

  const { data: existentes } = await db
    .from("assinatura_empresa")
    .select("id_assinatura, status")
    .eq("id_empresa", idEmpresa)
    .eq("status", "ativa");

  for (const row of existentes || []) {
    await db
      .from("assinatura_empresa")
      .update({ status: "cancelada", data_fim: agora.toISOString() })
      .eq("id_assinatura", row.id_assinatura);
  }

  const { data: criada, error: eIns } = await db
    .from("assinatura_empresa")
    .insert({
      id_empresa: idEmpresa,
      id_plano: plano.id_plano,
      status: "ativa",
      data_inicio: agora.toISOString(),
      data_fim: dataFim,
      email_assinatura: emailAssinatura,
    })
    .select("id_assinatura, status, data_inicio, data_fim")
    .maybeSingle();

  if (eIns) {
    return { ok: false, status: 500, error: eIns.message || "Falha ao gravar assinatura simulada." };
  }

  return {
    ok: true,
    precisa_empresa: false,
    id_empresa: idEmpresa,
    assinatura: criada,
    plano: {
      id_plano: plano.id_plano,
      slug,
      nome: plano.nome,
      descricao: plano.descricao,
      valor_mensal: plano.valor_mensal,
      limite_posts_mes: plano.limite_posts_mes,
      limite_contas: plano.limite_contas,
      limite_usuarios: plano.limite_usuarios,
      status: "ativa",
      vigente: true,
      data_fim: dataFim,
    },
    message: `Plano ${plano.nome} ativado (simulação de pagamento).`,
  };
}

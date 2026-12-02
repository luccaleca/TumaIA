import { toClientError } from "../../lib/clientError.js";
import { z } from "zod";
import { db } from "../../modules/empresas/shared.js";
import { buscarPlanoAtual } from "../../modules/empresas/planoAtualService.js";
import { ativarPlanoSimulado } from "../../modules/empresas/planoSimuladoService.js";

const queryPlano = z.object({
  id_empresa: z.string().uuid().optional(),
});

const bodyPlanoSimulado = z.object({
  plano: z.enum(["basic", "plus", "pro"]),
  id_empresa: z.string().uuid().optional(),
});

export function registerPlanoRoutes(r) {
  /** Plano da empresa ativa do usuário (ou da empresa pedida, se ele for membro). */
  r.get("/plano-atual", async (req, res) => {
    try {
      const query = queryPlano.safeParse(req.query);
      if (!query.success) {
        res.status(400).json({ error: "id_empresa inválido" });
        return;
      }
      const supabase = db();
      if (!supabase) {
        res.status(503).json({ error: "Serviço temporariamente indisponível. Tente de novo em instantes." });
        return;
      }
      const out = await buscarPlanoAtual(supabase, {
        idUsuario: req.usuario.id_usuario,
        idEmpresaPreferida: query.data.id_empresa ?? null,
      });
      res.json(out);
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Erro interno";
      console.error("empresas.plano-atual:", e);
      if (!res.headersSent) res.status(500).json(toClientError(msg, "generic", "INTERNAL"));
    }
  });

  /**
   * Simulação de checkout (sem gateway). Ativa assinatura na empresa do usuário
   * ou devolve plano pendente se ainda não houver empresa.
   */
  r.post("/plano-simulado", async (req, res) => {
    try {
      const parsed = bodyPlanoSimulado.safeParse(req.body ?? {});
      if (!parsed.success) {
        res.status(400).json({ error: "Informe o plano: basic, plus ou pro." });
        return;
      }
      const supabase = db();
      if (!supabase) {
        res.status(503).json({ error: "Serviço temporariamente indisponível. Tente de novo em instantes." });
        return;
      }
      const out = await ativarPlanoSimulado(supabase, {
        idUsuario: req.usuario.id_usuario,
        emailUsuario: req.usuario.email,
        planoSlug: parsed.data.plano,
        idEmpresaPreferida: parsed.data.id_empresa ?? null,
      });
      if (!out.ok) {
        res.status(out.status || 500).json({ error: out.error });
        return;
      }
      res.json(out);
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Erro interno";
      console.error("empresas.plano-simulado:", e);
      if (!res.headersSent) res.status(500).json(toClientError(msg, "generic", "INTERNAL"));
    }
  });
}

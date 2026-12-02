import { toClientError } from "../../lib/clientError.js";
import { z } from "zod";
import {
  PASTA_IDENTIDADE_MARCA_NOME,
  PASTA_UPLOAD_RAIZ_NOME,
  coletarSubpastas,
  contarConteudoPasta,
  createPastaBody,
  db,
  getMembroAtivoEmpresa,
  getOrCreatePastaUploadRaiz,
  liberarNomePastaInativa,
  nomePastaSoftDeleted,
  removerPastaComConteudo,
  reparentPastasAcervoOrfas,
  resolvePastaPaiAcervo,
  patchPastaBody,
  pastaParam,
  podeGerenciarMidias,
} from "../../modules/empresas/shared.js";

export function registerPastasRoutes(r) {
  r.get("/:idEmpresa/pastas", async (req, res) => {
    try {
      const idEmpresa = z.string().uuid().safeParse(req.params.idEmpresa);
      if (!idEmpresa.success) {
        res.status(400).json({ error: "id_empresa inválido" });
        return;
      }
      const supabase = db();
      if (!supabase) {
        res.status(503).json({ error: "Serviço temporariamente indisponível. Tente de novo em instantes." });
        return;
      }
      const { data: membro, error: ePerm } = await getMembroAtivoEmpresa(
        supabase,
        idEmpresa.data,
        req.usuario.id_usuario,
      );
      if (ePerm) {
        res.status(500).json({ error: ePerm.message });
        return;
      }
      if (!membro) {
        res.status(403).json({ error: "Sem permissão para acessar pastas desta empresa" });
        return;
      }

      let idPastaUploadRaiz;
      try {
        idPastaUploadRaiz = await getOrCreatePastaUploadRaiz(supabase, idEmpresa.data);
        await reparentPastasAcervoOrfas(supabase, idEmpresa.data, idPastaUploadRaiz);
      } catch (e) {
        const msg = e instanceof Error ? e.message : "Erro ao garantir pasta da raiz";
        res.status(500).json(toClientError(msg, "generic", "INTERNAL"));
        return;
      }

      const { data: pastas, error: eList } = await supabase
        .from("pasta")
        .select("*")
        .eq("id_empresa", idEmpresa.data)
        .eq("ativo", true)
        .order("nome", { ascending: true });
      if (eList) {
        res.status(500).json({ error: eList.message });
        return;
      }
      const visiveis = (pastas || []).filter((p) => {
        const nome = String(p.nome ?? "").trim();
        if (nome === PASTA_IDENTIDADE_MARCA_NOME) return false;
        if (p.id_pasta === idPastaUploadRaiz) return false;
        return true;
      });
      res.json({
        pastas: visiveis,
        id_pasta_upload_raiz: idPastaUploadRaiz,
      });
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Erro interno";
      console.error("empresas.listPastas:", e);
      if (!res.headersSent) res.status(500).json(toClientError(msg, "generic", "INTERNAL"));
    }
  });

  r.post("/:idEmpresa/pastas", async (req, res) => {
    try {
      const idEmpresa = z.string().uuid().safeParse(req.params.idEmpresa);
      if (!idEmpresa.success) {
        res.status(400).json({ error: "id_empresa inválido" });
        return;
      }
      const parsed = createPastaBody.safeParse(req.body ?? {});
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.flatten() });
        return;
      }
      const supabase = db();
      if (!supabase) {
        res.status(503).json({ error: "Serviço temporariamente indisponível. Tente de novo em instantes." });
        return;
      }
      const { data: membro, error: ePerm } = await getMembroAtivoEmpresa(
        supabase,
        idEmpresa.data,
        req.usuario.id_usuario,
      );
      if (ePerm) {
        res.status(500).json({ error: ePerm.message });
        return;
      }
      if (!membro || !podeGerenciarMidias(membro.cargo)) {
        res.status(403).json({ error: "Sem permissão para criar pasta" });
        return;
      }

      let idPastaPai;
      try {
        idPastaPai = await resolvePastaPaiAcervo(supabase, idEmpresa.data, parsed.data.id_pasta_pai ?? null);
      } catch (e) {
        const msg = e instanceof Error ? e.message : "Erro ao resolver pasta pai";
        res.status(500).json(toClientError(msg, "generic", "INTERNAL"));
        return;
      }
      const nomePasta = parsed.data.nome.trim();
      try {
        await liberarNomePastaInativa(supabase, idEmpresa.data, idPastaPai, nomePasta);
      } catch (eLib) {
        const msg = eLib instanceof Error ? eLib.message : "Erro ao liberar nome de pasta";
        res.status(500).json(toClientError(msg, "generic", "INTERNAL"));
        return;
      }
      const row = {
        id_empresa: idEmpresa.data,
        id_pasta_pai: idPastaPai,
        nome: nomePasta,
        ativo: true,
      };
      const { data: created, error: eCreate } = await supabase
        .from("pasta")
        .insert(row)
        .select("*")
        .single();
      if (eCreate) {
        const msg = String(eCreate.message || "");
        if (/duplicate|unique/i.test(msg)) {
          res.status(409).json({ error: "Já existe uma pasta com esse nome nesse nível" });
          return;
        }
        res.status(500).json({ error: eCreate.message });
        return;
      }
      res.status(201).json({ pasta: created });
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Erro interno";
      console.error("empresas.createPasta:", e);
      if (!res.headersSent) res.status(500).json(toClientError(msg, "generic", "INTERNAL"));
    }
  });

  r.patch("/:idEmpresa/pastas/:idPasta", async (req, res) => {
    try {
      const p = pastaParam.safeParse(req.params);
      if (!p.success) {
        res.status(400).json({ error: p.error.flatten() });
        return;
      }
      const parsed = patchPastaBody.safeParse(req.body ?? {});
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.flatten() });
        return;
      }
      const supabase = db();
      if (!supabase) {
        res.status(503).json({ error: "Serviço temporariamente indisponível. Tente de novo em instantes." });
        return;
      }
      const { data: membro, error: ePerm } = await getMembroAtivoEmpresa(
        supabase,
        p.data.idEmpresa,
        req.usuario.id_usuario,
      );
      if (ePerm) {
        res.status(500).json({ error: ePerm.message });
        return;
      }
      if (!membro || !podeGerenciarMidias(membro.cargo)) {
        res.status(403).json({ error: "Sem permissão para alterar pasta" });
        return;
      }

      const { data: pastaRow, error: eFind } = await supabase
        .from("pasta")
        .select("id_pasta, id_empresa, id_pasta_pai, nome, ativo")
        .eq("id_pasta", p.data.idPasta)
        .eq("id_empresa", p.data.idEmpresa)
        .eq("ativo", true)
        .maybeSingle();
      if (eFind) {
        res.status(500).json({ error: eFind.message });
        return;
      }
      if (!pastaRow) {
        res.status(404).json({ error: "Pasta não encontrada" });
        return;
      }

      let idPastaUploadRaiz = null;
      try {
        idPastaUploadRaiz = await getOrCreatePastaUploadRaiz(supabase, p.data.idEmpresa);
      } catch (e) {
        const msg = e instanceof Error ? e.message : "Erro ao resolver área de trabalho";
        res.status(500).json(toClientError(msg, "generic", "INTERNAL"));
        return;
      }

      const curPai = pastaRow.id_pasta_pai ?? null;
      const wantPai = parsed.data.id_pasta_pai;
      const wantNomeIn = parsed.data.nome;
      let destPai = wantPai !== undefined ? wantPai : curPai;
      if (wantPai !== undefined && wantPai == null) {
        destPai = idPastaUploadRaiz;
      }
      const destNome = wantNomeIn !== undefined ? wantNomeIn.trim() : pastaRow.nome;

      if (
        pastaRow.nome === PASTA_UPLOAD_RAIZ_NOME &&
        pastaRow.id_pasta_pai == null &&
        wantNomeIn !== undefined &&
        destNome !== PASTA_UPLOAD_RAIZ_NOME
      ) {
        res.status(400).json({
          error: `A pasta "${PASTA_UPLOAD_RAIZ_NOME}" na raiz não pode ser renomeada.`,
        });
        return;
      }

      const mudouPai = wantPai !== undefined && destPai !== curPai;
      const mudouNome = wantNomeIn !== undefined && destNome !== pastaRow.nome;

      if (!mudouPai && !mudouNome) {
        res.json({ pasta: pastaRow });
        return;
      }

      async function conflitoNomeEm(nomeChecar, idPastaPaiDest, excetoId) {
        let q = supabase
          .from("pasta")
          .select("id_pasta")
          .eq("id_empresa", p.data.idEmpresa)
          .eq("nome", nomeChecar)
          .eq("ativo", true)
          .neq("id_pasta", excetoId);
        q = idPastaPaiDest === null ? q.is("id_pasta_pai", null) : q.eq("id_pasta_pai", idPastaPaiDest);
        const { data: c } = await q.maybeSingle();
        return !!c;
      }

      if (!mudouPai && mudouNome) {
        if (await conflitoNomeEm(destNome, curPai, p.data.idPasta)) {
          res.status(409).json({ error: "Já existe uma pasta com esse nome nesse nível" });
          return;
        }
        try {
          await liberarNomePastaInativa(supabase, p.data.idEmpresa, curPai, destNome);
        } catch (eLib) {
          const msg = eLib instanceof Error ? eLib.message : "Erro ao liberar nome de pasta";
          res.status(500).json(toClientError(msg, "generic", "INTERNAL"));
          return;
        }
        const { data: atualizada, error: eUp } = await supabase
          .from("pasta")
          .update({
            nome: destNome,
            data_atualizacao: new Date().toISOString(),
          })
          .eq("id_pasta", p.data.idPasta)
          .eq("id_empresa", p.data.idEmpresa)
          .select("*")
          .single();
        if (eUp) {
          const msg = String(eUp.message || "");
          if (/duplicate|unique/i.test(msg)) {
            res.status(409).json({ error: "Já existe uma pasta com esse nome nesse nível" });
            return;
          }
          res.status(500).json({ error: eUp.message });
          return;
        }
        res.json({ pasta: atualizada });
        return;
      }

      const novoPai = destPai;
      if (pastaRow.id_pasta === idPastaUploadRaiz) {
        res.status(400).json({ error: "A área de trabalho do acervo não pode ser movida." });
        return;
      }
      if (novoPai === p.data.idPasta) {
        res.status(400).json({ error: "Uma pasta não pode ser pai dela mesma" });
        return;
      }

      if (novoPai) {
        const { data: paiRow, error: ePai } = await supabase
          .from("pasta")
          .select("id_pasta")
          .eq("id_pasta", novoPai)
          .eq("id_empresa", p.data.idEmpresa)
          .eq("ativo", true)
          .maybeSingle();
        if (ePai) {
          res.status(500).json({ error: ePai.message });
          return;
        }
        if (!paiRow) {
          res.status(400).json({ error: "Pasta de destino inválida" });
          return;
        }
        const { data: todas, error: eTodas } = await supabase
          .from("pasta")
          .select("id_pasta, id_pasta_pai")
          .eq("id_empresa", p.data.idEmpresa)
          .eq("ativo", true);
        if (eTodas) {
          res.status(500).json({ error: eTodas.message });
          return;
        }
        const sub = coletarSubpastas(todas || [], p.data.idPasta);
        if (sub.has(novoPai)) {
          res.status(400).json({ error: "Não é possível mover uma pasta para dentro dela mesma" });
          return;
        }
      }

      if (await conflitoNomeEm(destNome, novoPai, p.data.idPasta)) {
        res.status(409).json({ error: "Já existe uma pasta com esse nome nesse nível" });
        return;
      }

      try {
        await liberarNomePastaInativa(supabase, p.data.idEmpresa, novoPai, destNome);
      } catch (eLib) {
        const msg = eLib instanceof Error ? eLib.message : "Erro ao liberar nome de pasta";
        res.status(500).json(toClientError(msg, "generic", "INTERNAL"));
        return;
      }

      const { data: atualizada, error: eUp } = await supabase
        .from("pasta")
        .update({
          id_pasta_pai: novoPai,
          nome: destNome,
          data_atualizacao: new Date().toISOString(),
        })
        .eq("id_pasta", p.data.idPasta)
        .eq("id_empresa", p.data.idEmpresa)
        .select("*")
        .single();
      if (eUp) {
        const msg = String(eUp.message || "");
        if (/duplicate|unique/i.test(msg)) {
          res.status(409).json({ error: "Já existe uma pasta com esse nome nesse nível" });
          return;
        }
        res.status(500).json({ error: eUp.message });
        return;
      }
      res.json({ pasta: atualizada });
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Erro interno";
      console.error("empresas.patchPasta:", e);
      if (!res.headersSent) res.status(500).json(toClientError(msg, "generic", "INTERNAL"));
    }
  });

  r.delete("/:idEmpresa/pastas/:idPasta", async (req, res) => {
    try {
      const p = pastaParam.safeParse(req.params);
      if (!p.success) {
        res.status(400).json({ error: p.error.flatten() });
        return;
      }
      const supabase = db();
      if (!supabase) {
        res.status(503).json({ error: "Serviço temporariamente indisponível. Tente de novo em instantes." });
        return;
      }
      const { data: membro, error: ePerm } = await getMembroAtivoEmpresa(
        supabase,
        p.data.idEmpresa,
        req.usuario.id_usuario,
      );
      if (ePerm) {
        res.status(500).json({ error: ePerm.message });
        return;
      }
      if (!membro || !podeGerenciarMidias(membro.cargo)) {
        res.status(403).json({ error: "Sem permissão para remover pasta" });
        return;
      }

      let idPastaUploadRaiz;
      try {
        idPastaUploadRaiz = await getOrCreatePastaUploadRaiz(supabase, p.data.idEmpresa);
      } catch (e) {
        const msg = e instanceof Error ? e.message : "Erro ao resolver área de trabalho";
        res.status(500).json(toClientError(msg, "generic", "INTERNAL"));
        return;
      }
      if (p.data.idPasta === idPastaUploadRaiz) {
        res.status(400).json({ error: "A área de trabalho do acervo não pode ser removida." });
        return;
      }

      const { data: pastaIdentidade } = await supabase
        .from("pasta")
        .select("id_pasta")
        .eq("id_empresa", p.data.idEmpresa)
        .eq("nome", PASTA_IDENTIDADE_MARCA_NOME)
        .eq("ativo", true)
        .maybeSingle();
      const idPastaIdentidade = pastaIdentidade?.id_pasta
        ? String(pastaIdentidade.id_pasta).trim()
        : null;
      if (idPastaIdentidade && p.data.idPasta === idPastaIdentidade) {
        res.status(400).json({ error: "A pasta de identidade da marca não pode ser removida." });
        return;
      }

      const recursive =
        String(req.query?.recursive ?? "")
          .trim()
          .toLowerCase() === "1" ||
        String(req.query?.recursive ?? "")
          .trim()
          .toLowerCase() === "true";

      const { subpastas, midias } = await contarConteudoPasta(supabase, p.data.idEmpresa, p.data.idPasta);
      const temConteudo = subpastas > 0 || midias > 0;

      if (temConteudo && !recursive) {
        res.status(409).json({
          error:
            subpastas > 0 && midias > 0
              ? `A pasta não está vazia (${subpastas} subpasta${subpastas === 1 ? "" : "s"} e ${midias} mídia${midias === 1 ? "" : "s"}).`
              : subpastas > 0
                ? `A pasta não está vazia (${subpastas} subpasta${subpastas === 1 ? "" : "s"}). Abra a pasta, esvazie ou confirme remoção com todo o conteúdo.`
                : `A pasta não está vazia (${midias} mídia${midias === 1 ? "" : "s"}). Remova as mídias antes ou confirme remoção com todo o conteúdo.`,
          subpastas,
          midias,
          codigo: "PASTA_NAO_VAZIA",
        });
        return;
      }

      if (recursive && temConteudo) {
        const proteger = new Set([idPastaUploadRaiz]);
        if (idPastaIdentidade) proteger.add(idPastaIdentidade);
        const stats = await removerPastaComConteudo(supabase, p.data.idEmpresa, p.data.idPasta, {
          protegerIds: proteger,
        });
        res.json({
          removida: true,
          id_pasta: p.data.idPasta,
          recursivo: true,
          ...stats,
        });
        return;
      }

      const { error: eDelete } = await supabase
        .from("pasta")
        .update({
          ativo: false,
          nome: nomePastaSoftDeleted(p.data.idPasta),
          data_atualizacao: new Date().toISOString(),
        })
        .eq("id_pasta", p.data.idPasta)
        .eq("id_empresa", p.data.idEmpresa)
        .eq("ativo", true);
      if (eDelete) {
        res.status(500).json({ error: eDelete.message });
        return;
      }
      res.json({ removida: true, id_pasta: p.data.idPasta });
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Erro interno";
      console.error("empresas.deletePasta:", e);
      if (!res.headersSent) res.status(500).json(toClientError(msg, "generic", "INTERNAL"));
    }
  });
}

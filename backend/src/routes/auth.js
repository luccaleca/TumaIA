import { toClientError } from "../lib/clientError.js";
import { Router } from "express";
import { randomUUID } from "crypto";
import {
  loginBody,
  patchMeBody,
  registerBody,
} from "../modules/auth/registerPayload.schema.js";
import { env } from "../config.js";
import { getSupabaseAdmin, getSupabaseAnon } from "../supabaseAdmin.js";
import { requireUserJwt } from "../middleware/requireUserJwt.js";
import { loadUsuarioParaMe } from "../modules/auth/usuarioMeService.js";
import { withDonoPlataformaFlag } from "../modules/auth/plataformaAdmin.js";
import {
  putEmpresaAtivaBody,
  saveUsuarioEmpresaUltima,
} from "../modules/auth/usuarioEmpresaUltimaService.js";
import { telefoneUsuarioParaDb } from "../modules/auth/telefoneUsuario.js";

const r = Router();

/**
 * Cadastro: cria usuário no Supabase Auth e linha em public.usuarios.
 * Chamado pelo site (front) com JSON; requer SUPABASE_URL + service role no backend.
 */
r.post("/register", async (req, res) => {
  try {
    const parsed = registerBody.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }

    const db = getSupabaseAdmin();
    if (!db) {
      res.status(503).json({ error: "Serviço temporariamente indisponível. Tente de novo em instantes." });
      return;
    }

    const { nome, email, senha, telefone } = parsed.data;

    const { data: authData, error: authError } = await db.auth.admin.createUser({
      email,
      password: senha,
      email_confirm: true,
      user_metadata: { nome },
    });

    if (authError) {
      console.error("auth.register:", authError);
      const statusNum = Number(authError.status);
      const unreachable =
        statusNum === 0 ||
        statusNum === 504 ||
        statusNum === 521 ||
        statusNum === 522 ||
        statusNum === 503 ||
        statusNum === 502 ||
        authError.name === "AuthRetryableFetchError" ||
        /fetch failed|network|ECONNREFUSED|ENOTFOUND|getaddrinfo|timeout/i.test(
          String(authError.message || ""),
        );
      if (unreachable) {
        res.status(503).json({
          error: "Não conseguimos conectar. Tente de novo em instantes.",
          code: "AUTH_UNAVAILABLE",
        });
        return;
      }
      const raw = String(authError.message || "");
      const status = /already|duplicate|exists/i.test(raw) ? 409 : 400;
      res.status(status).json(
        toClientError(
          status === 409 ? "Este e-mail já está cadastrado." : "Não foi possível concluir o cadastro.",
          "generic",
          status === 409 ? "EMAIL_EXISTS" : "REGISTER_FAILED",
        ),
      );
      return;
    }

    const userId = authData.user?.id;
    if (!userId) {
      res.status(500).json({ error: "Não foi possível concluir o cadastro. Tente novamente." });
      return;
    }

    /**
     * Reforço: em alguns projetos o hash da senha fica inconsistente só com createUser.
     * O hash (bcrypt) é sempre gerado pelo GoTrue no Supabase — aqui só regravamos a mesma senha em texto.
     */
    const { error: pwdFixErr } = await db.auth.admin.updateUserById(userId, {
      password: senha,
    });
    if (pwdFixErr) {
      try {
        await db.auth.admin.deleteUser(userId);
      } catch (delErr) {
        console.error("auth.register: rollback após falha em updateUserById", delErr);
      }
      console.error("auth.register pwdFix:", pwdFixErr);
      res.status(500).json(toClientError(null, "generic", "REGISTER_FAILED"));
      return;
    }

    const id_usuario = randomUUID();

    const { error: insertError } = await db.from("usuario").insert({
      id_usuario,
      auth_user_id: userId,
      nome,
      email,
      telefone: parsed.data.telefone,
      ativo: true,
    });

    if (insertError) {
      try {
        await db.auth.admin.deleteUser(userId);
      } catch (delErr) {
        console.error("auth.register: falha ao remover usuário Auth após erro no insert", delErr);
      }
      console.error("auth.register insert:", insertError);
      res.status(500).json(toClientError(insertError, "generic", "REGISTER_FAILED"));
      return;
    }

    let login_probe = undefined;
    if (env.AUTH_DEBUG_LOGIN_PROBE) {
      const anon = getSupabaseAnon();
      if (anon) {
        const p = await anon.auth.signInWithPassword({ email, password: senha });
        login_probe = p.error
          ? {
              ok: false,
              message: p.error.message,
              ...(typeof p.error.code === "string" && { code: p.error.code }),
            }
          : { ok: true };
      } else {
        login_probe = {
          ok: false,
          skipped: "SUPABASE_ANON_KEY ausente — não dá para testar login no servidor",
        };
      }
    }

    res.status(201).json({
      id_usuario,
      auth_user_id: userId,
      email,
      nome,
      ...(login_probe !== undefined && { login_probe }),
    });
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Erro interno";
    console.error("auth.register:", e);
    if (!res.headersSent) {
      res.status(500).json(toClientError(msg, "generic", "INTERNAL"));
    }
  }
});

/**
 * Login: valida e-mail/senha no Supabase Auth e devolve o JWT (para o front usar em /auth/me).
 * Requer SUPABASE_URL e SUPABASE_ANON_KEY no servidor (anon não vai para o browser nesta demo).
 */
r.post("/login", async (req, res) => {
  try {
    const parsed = loginBody.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }

    const anon = getSupabaseAnon();
    if (!anon) {
      console.error("auth.login: anon client ausente");
      res.status(503).json(toClientError(null, "auth", "AUTH_UNAVAILABLE"));
      return;
    }

    const { email, senha } = parsed.data;
    const { data, error } = await anon.auth.signInWithPassword({
      email,
      password: senha,
    });

    if (error) {
      console.error("auth.login:", error, {
        email,
        password_length: senha.length,
      });
      const statusNum = Number(error.status);
      const unreachable =
        statusNum === 0 ||
        statusNum === 504 ||
        statusNum === 521 ||
        statusNum === 522 ||
        statusNum === 503 ||
        statusNum === 502 ||
        error.name === "AuthRetryableFetchError" ||
        /fetch failed|network|ECONNREFUSED|ENOTFOUND|getaddrinfo|timeout/i.test(
          String(error.message || ""),
        );
      if (unreachable) {
        console.error("auth.login supabase_unreachable:", error);
      }
      const errorMessage = unreachable
        ? "Não conseguimos conectar. Tente de novo em instantes."
        : !error.message || error.message === "{}" || /\.env|supabase|API_KEY/i.test(String(error.message))
          ? "E-mail ou senha incorretos."
          : "E-mail ou senha incorretos.";
      res.status(unreachable ? 503 : 401).json({
        error: errorMessage,
        code: unreachable ? "supabase_unreachable" : "AUTH_FAILED",
      });
      return;
    }

    const s = data.session;
    if (!s?.access_token) {
      res.status(500).json({ error: "Não foi possível entrar agora. Tente novamente." });
      return;
    }

    res.json({
      access_token: s.access_token,
      refresh_token: s.refresh_token,
      expires_in: s.expires_in,
      token_type: s.token_type,
      user: s.user
        ? { id: s.user.id, email: s.user.email }
        : undefined,
    });
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Erro interno";
    console.error("auth.login:", e);
    if (!res.headersSent) {
      res.status(500).json(toClientError(msg, "generic", "INTERNAL"));
    }
  }
});

/**
 * Refresh: troca refresh_token por novo access_token no Supabase Auth.
 */
r.post("/refresh", async (req, res) => {
  try {
    const refreshTokenRaw = req.body?.refresh_token;
    const refreshToken =
      typeof refreshTokenRaw === "string" ? refreshTokenRaw.trim() : "";

    if (!refreshToken) {
      res.status(400).json(toClientError(null, "auth", "REFRESH_MISSING"));
      return;
    }

    const anon = getSupabaseAnon();
    if (!anon) {
      console.error("auth.refresh: anon client ausente");
      res.status(503).json(toClientError(null, "auth", "AUTH_UNAVAILABLE"));
      return;
    }

    const { data, error } = await anon.auth.refreshSession({
      refresh_token: refreshToken,
    });

    if (error) {
      console.error("auth.refresh:", error);
      res.status(401).json(toClientError(null, "auth", "AUTH_EXPIRED"));
      return;
    }

    const s = data.session;
    if (!s?.access_token) {
      res.status(500).json({ error: "Não foi possível renovar a sessão. Entre novamente." });
      return;
    }

    res.json({
      access_token: s.access_token,
      refresh_token: s.refresh_token,
      expires_in: s.expires_in,
      token_type: s.token_type,
      user: s.user
        ? { id: s.user.id, email: s.user.email }
        : undefined,
    });
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Erro interno";
    console.error("auth.refresh:", e);
    if (!res.headersSent) {
      res.status(500).json(toClientError(msg, "generic", "INTERNAL"));
    }
  }
});

/**
 * Perfil do usuário logado (JWT do Supabase no header Authorization).
 */
r.get("/me", requireUserJwt, async (req, res) => {
  try {
    const db = getSupabaseAdmin();
    if (!db) {
      res.status(503).json({ error: "Serviço temporariamente indisponível. Tente de novo em instantes." });
      return;
    }

    const out = await loadUsuarioParaMe(db, req.authUserId);
    if (!out.ok) {
      res.status(out.status).json({ error: out.error });
      return;
    }
    res.json({
      usuario: withDonoPlataformaFlag(out.usuario, env.TUMAIA_PLATAFORMA_ADMIN_EMAILS),
    });
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Erro interno";
    console.error("auth.me:", e);
    if (!res.headersSent) {
      res.status(500).json(toClientError(msg, "generic", "INTERNAL"));
    }
  }
});

/**
 * Atualiza dados do usuário logado em public.usuarios.
 * Se enviar email ou nome, sincroniza também com Supabase Auth.
 */
r.patch("/me", requireUserJwt, async (req, res) => {
  try {
    const parsed = patchMeBody.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }

    const db = getSupabaseAdmin();
    if (!db) {
      res.status(503).json({ error: "Serviço temporariamente indisponível. Tente de novo em instantes." });
      return;
    }

    const { nome, telefone, email } = parsed.data;

    if (nome !== undefined || email !== undefined) {
      const authUpdate = {};
      if (email !== undefined) authUpdate.email = email;
      if (nome !== undefined) authUpdate.user_metadata = { nome };

      const { error: authErr } = await db.auth.admin.updateUserById(
        req.authUserId,
        authUpdate,
      );
      if (authErr) {
        console.error("auth.patchMe auth:", authErr);
        res.status(400).json(toClientError(authErr, "generic", "PROFILE_UPDATE"));
        return;
      }
    }

    const rowUpdates = {};
    if (nome !== undefined) rowUpdates.nome = nome;
    if (telefone !== undefined) rowUpdates.telefone = telefoneUsuarioParaDb(telefone);
    if (email !== undefined) rowUpdates.email = email;

    const { data, error } = await db
      .from("usuario")
      .update(rowUpdates)
      .eq("auth_user_id", req.authUserId)
      .select("*")
      .maybeSingle();

    if (error) {
      console.error("auth.patchMe update:", error);
      res.status(500).json(toClientError(error, "generic", "PROFILE_UPDATE"));
      return;
    }

    if (!data) {
      res.status(404).json(toClientError("Perfil não encontrado.", "generic", "PROFILE_MISSING"));
      return;
    }

    res.json({
      usuario: withDonoPlataformaFlag(data, env.TUMAIA_PLATAFORMA_ADMIN_EMAILS),
    });
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Erro interno";
    console.error("auth.patchMe:", e);
    if (!res.headersSent) {
      res.status(500).json(toClientError(msg, "generic", "INTERNAL"));
    }
  }
});

/**
 * Salva a última empresa usada no painel (persiste entre sessões).
 */
r.put("/me/empresa-ativa", requireUserJwt, async (req, res) => {
  try {
    const parsed = putEmpresaAtivaBody.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }

    const db = getSupabaseAdmin();
    if (!db) {
      res.status(503).json({ error: "Serviço temporariamente indisponível. Tente de novo em instantes." });
      return;
    }

    const loaded = await loadUsuarioParaMe(db, req.authUserId);
    if (!loaded.ok) {
      res.status(loaded.status).json({ error: loaded.error });
      return;
    }

    const out = await saveUsuarioEmpresaUltima(
      db,
      loaded.usuario.id_usuario,
      parsed.data.id_empresa,
    );
    if (!out.ok) {
      res.status(out.status).json({ error: out.error });
      return;
    }

    res.json({ id_empresa_ultima: out.id_empresa_ultima });
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Erro interno";
    console.error("auth.putEmpresaAtiva:", e);
    if (!res.headersSent) {
      res.status(500).json(toClientError(msg, "generic", "INTERNAL"));
    }
  }
});

export default r;
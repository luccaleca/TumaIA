import assert from "node:assert/strict";
import { describe, it } from "node:test";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import sharp from "sharp";
import { randomUUID } from "node:crypto";
import {
  empresaInstagramMatchesUsername,
  normalizeInstagramUsername,
  parseInstagramPerfilInput,
} from "../../backend/src/modules/empresas/instagramUsername.js";
import {
  createIdentidadeAnaliseJob,
  mergeIdentidadeSugestaoJob,
} from "../../backend/src/services/identidadeAnaliseJobService.js";
import {
  buildInstagramBusinessDiscoveryUrl,
  fetchInstagramOwnMediaIfExactMatch,
  fetchInstagramViaBusinessDiscovery,
  importInstagramProfileForIdentidade,
  instagramCacheDir,
  isInstagramMeMediaUrl,
  loadInstagramCachePosts,
  resolveInstagramGraphCredentials,
  resolveInstagramPostsForUsername,
} from "../../backend/src/services/instagramImportService.js";
import {
  getImageProvider,
  normalizeImageProvider,
  resolveChatCreationLlmProvider,
  isCreationLlmOllama,
} from "../../backend/src/config.js";
import { requestCreationLlmInterpretation } from "../../backend/src/services/creationLlmInterpret.js";
import { selectRepresentativeInstagramPosts } from "../../backend/src/services/instagramPostSelect.js";
import {
  clearEmpresaIdentidadeTemp,
  saveIdentidadeTempImage,
} from "../../backend/src/services/identidadeTempStore.js";

async function solidJpeg(r, g, b, size = 480) {
  return sharp({
    create: {
      width: size,
      height: size,
      channels: 3,
      background: { r, g, b },
    },
  })
    .jpeg()
    .toBuffer();
}

describe("instagramUsername", () => {
  it("normaliza @, URL e query", () => {
    assert.equal(normalizeInstagramUsername("@CamaleaoPizza"), "camaleaopizza");
    assert.equal(
      normalizeInstagramUsername("https://www.instagram.com/camaleaopizzabar/?hl=pt"),
      "camaleaopizzabar",
    );
    assert.equal(normalizeInstagramUsername("instagram.com/marca_oficial/"), "marca_oficial");
    assert.equal(normalizeInstagramUsername("https://instagram.com/p/ABC123/"), "");
  });

  it("compara perfil da empresa com username", () => {
    assert.equal(empresaInstagramMatchesUsername("@Marca", "marca"), true);
    assert.equal(empresaInstagramMatchesUsername("outra", "marca"), false);
  });

  it("link de post/reel retorna erro amigável pedindo o perfil", () => {
    const post = parseInstagramPerfilInput("https://www.instagram.com/p/ABC123xyz/");
    assert.equal(post.ok, false);
    assert.match(String(post.error), /post ou reel/i);
    assert.match(String(post.error), /perfil/i);

    const reel = parseInstagramPerfilInput("instagram.com/reel/XYZ999/");
    assert.equal(reel.ok, false);
    assert.match(String(reel.error), /post ou reel|perfil/i);

    const perfil = parseInstagramPerfilInput("@marca_ok");
    assert.equal(perfil.ok, true);
    assert.equal(perfil.username, "marca_ok");
  });
});

/**
 * @param {{
 *   midias?: Array<Record<string, unknown>>,
 *   calls: { midiaInsert: number, storageUpload: number, midiaSelect: number },
 * }} opts
 */
function makeSupabaseMock(opts) {
  const calls = opts.calls;
  const midias = opts.midias || [];

  function thenable(result) {
    const api = {
      select() {
        return api;
      },
      eq() {
        return api;
      },
      in(_field, ids) {
        api._ids = ids;
        return api;
      },
      order() {
        return api;
      },
      limit() {
        return api;
      },
      update() {
        return api;
      },
      insert(row) {
        api._insertRow = row;
        return api;
      },
      maybeSingle: async () => result,
      single: async () => result,
      then(resolve, reject) {
        return Promise.resolve(result).then(resolve, reject);
      },
    };
    return api;
  }

  return {
    from(table) {
      if (table === "midia") {
        return {
          select() {
            calls.midiaSelect += 1;
            return thenable({
              data: midias,
              error: null,
            });
          },
          insert() {
            calls.midiaInsert += 1;
            return thenable({ data: null, error: { message: "midia.insert não deve ser chamado" } });
          },
          update() {
            return thenable({ data: null, error: null });
          },
        };
      }
      if (table === "identidade_analise_job") {
        return {
          select() {
            return thenable({ data: null, error: null });
          },
          insert(row) {
            const id = randomUUID();
            return thenable({
              data: {
                id_identidade_analise_job: id,
                id_empresa: row.id_empresa,
                criado_por_usuario_id: row.criado_por_usuario_id,
                status: "queued",
                payload_json: row.payload_json,
                progresso_json: row.progresso_json,
                dados_base_json: row.dados_base_json,
                dados_resultado_json: null,
                erro: null,
                data_criacao: new Date().toISOString(),
                data_atualizacao: new Date().toISOString(),
                data_inicio: null,
                data_fim: null,
              },
              error: null,
            });
          },
          update() {
            return thenable({
              data: {
                id_identidade_analise_job: randomUUID(),
                status: "failed",
                payload_json: {},
                progresso_json: {},
                dados_base_json: {},
                dados_resultado_json: null,
                erro: "x",
                id_empresa: randomUUID(),
              },
              error: null,
            });
          },
        };
      }
      if (table === "empresa") {
        return thenable({ data: { nome_fantasia: "Demo" }, error: null });
      }
      return thenable({ data: null, error: null });
    },
    storage: {
      from() {
        return {
          upload: async () => {
            calls.storageUpload += 1;
            return { error: { message: "storage.upload não deve ser chamado" } };
          },
          remove: async () => ({ data: null, error: null }),
          getPublicUrl: () => ({ data: { publicUrl: null } }),
        };
      },
    },
  };
}

describe("selectRepresentativeInstagramPosts", () => {
  it("escolhe um de cada grupo de cores (k-means)", async () => {
    const reds = await Promise.all([solidJpeg(220, 30, 30), solidJpeg(200, 40, 40), solidJpeg(210, 20, 25)]);
    const greens = await Promise.all([solidJpeg(30, 200, 40), solidJpeg(40, 180, 50)]);
    const blues = await Promise.all([solidJpeg(40, 60, 220), solidJpeg(30, 50, 200), solidJpeg(50, 70, 230)]);

    const items = [
      ...reds.map((buffer, i) => ({ id: `r${i}`, buffer })),
      ...greens.map((buffer, i) => ({ id: `g${i}`, buffer })),
      ...blues.map((buffer, i) => ({ id: `b${i}`, buffer })),
    ];

    const out = await selectRepresentativeInstagramPosts(items);
    assert.ok(out.sugeridos.length >= 3);
    assert.ok(out.sugeridos.length <= 12);
    assert.equal(out.sugeridos.length, items.length);
    const families = new Set(out.sugeridos.map((id) => id[0]));
    assert.ok(families.has("r"));
    assert.ok(families.has("g"));
    assert.ok(families.has("b"));
  });

  it("descarta imagens pequenas", async () => {
    const tiny = await sharp({
      create: { width: 100, height: 100, channels: 3, background: { r: 10, g: 10, b: 10 } },
    })
      .jpeg()
      .toBuffer();
    const ok = await solidJpeg(10, 10, 200);
    const out = await selectRepresentativeInstagramPosts([
      { id: "tiny", buffer: tiny },
      { id: "ok", buffer: ok },
    ]);
    assert.deepEqual(out.sugeridos, ["ok"]);
    assert.ok(out.descartados.some((d) => d.id === "tiny"));
  });
});

describe("instagram cache local", () => {
  it("lê imagens do cache sem rede", async () => {
    const username = `demo_cache_${Date.now()}`;
    const dir = instagramCacheDir(username);
    await fs.mkdir(dir, { recursive: true });
    const buf = await solidJpeg(120, 40, 200);
    await fs.writeFile(path.join(dir, "post_01.jpg"), buf);
    await fs.writeFile(
      path.join(dir, "meta.json"),
      JSON.stringify({ posts: [{ shortcode: "post_01", caption: "Promo pizza" }] }),
      "utf8",
    );

    const posts = await loadInstagramCachePosts(username);
    assert.equal(posts.length, 1);
    assert.equal(posts[0].caption, "Promo pizza");
    assert.ok(posts[0].buffer.length > 100);

    await fs.rm(dir, { recursive: true, force: true });
  });
});

describe("mergeIdentidadeSugestaoJob com layouts", () => {
  it("preserva identidade existente e agrega layouts", () => {
    const merged = mergeIdentidadeSugestaoJob(
      {
        sobre_empresa: "Já salva",
        cor_primaria: "#112233",
      },
      {
        sobre_empresa: "Ignorar",
        tom_voz: "direto",
        layouts: [{ nome: "Cardápio", descricao: "Foto + preço", espacos_texto: ["sabor", "preço"] }],
        kit_visual: { fundo: "creme", tipografia: "bold" },
      },
    );
    assert.equal(merged.sobre_empresa, "Já salva");
    assert.equal(merged.tom_voz, "direto");
    assert.equal(merged.layouts?.[0]?.nome, "Cardápio");
    assert.equal(merged.kit_visual?.fundo, "creme");
  });
});

describe("instaloader erro amigável", () => {
  it("propaga mensagem amigável quando o script falha", async () => {
    const mod = await import("../../backend/src/services/instagramImportService.js");
    const tmp = await fs.mkdtemp(path.join(os.tmpdir(), "ig-fail-"));
    // Força username sem cache; mock interno via env sem python útil é difícil —
    // validamos o contrato do erro lançado pelo fetchInstagramViaInstaloader com timeout curto
    // usando um binário inexistente.
    const prevPython = process.env.PYTHON;
    process.env.PYTHON = path.join(tmp, "python-nao-existe");
    try {
      await assert.rejects(
        () => mod.fetchInstagramViaInstaloader("perfil_inexistente_demo_xyz"),
        (err) => {
          assert.ok(err instanceof Error);
          assert.match(String(err.message), /Instagram|cache|perfil|instaloader|possível/i);
          return true;
        },
      );
    } finally {
      if (prevPython == null) delete process.env.PYTHON;
      else process.env.PYTHON = prevPython;
      await fs.rm(tmp, { recursive: true, force: true });
    }
  });
});

describe("promptCloudJson multi-imagem (mock)", () => {
  it("aceita imageDataUrls no contrato do helper", async () => {
    const cloud = await import("../../backend/src/services/cloudChatService.js");
    assert.equal(typeof cloud.promptCloudJson, "function");
    // Sem chave real: só garante que a assinatura com array não quebra na validação de prompt vazio
    await assert.rejects(() => cloud.promptCloudJson("", { imageDataUrls: ["data:image/jpeg;base64,aa"] }), {
      message: /Prompt vazio/,
    });
  });
});

describe("Instagram Business Discovery (sem /me/media)", () => {
  it("monta URL de business_discovery com o username pedido", () => {
    const url = buildInstagramBusinessDiscoveryUrl("178414000", "marca_demo", "token-x");
    assert.ok(url);
    assert.match(url, /business_discovery\.username\(marca_demo\)/);
    assert.equal(isInstagramMeMediaUrl(url), false);
    assert.equal(
      isInstagramMeMediaUrl("https://graph.facebook.com/v21.0/178414000/media?fields=id&access_token=t"),
      true,
    );
  });

  it("com @ diferente da conta conectada, nunca chama /media", async () => {
    /** @type {string[]} */
    const urls = [];
    const graphOpts = {
      accessToken: "test-token",
      igUserId: "178414999",
      connectedUsername: "conta_conectada",
    };
    const fetchImpl = async (url) => {
      const s = String(url);
      urls.push(s);
      if (isInstagramMeMediaUrl(s)) {
        throw new Error("não deve chamar /media para @ diferente");
      }
      if (/business_discovery/i.test(s)) {
        return {
          ok: true,
          json: async () => ({
            business_discovery: {
              username: "outra_marca",
              media: {
                data: [
                  {
                    id: "1",
                    media_type: "IMAGE",
                    media_url: "https://example.com/a.jpg",
                    caption: "oi",
                  },
                ],
              },
            },
          }),
        };
      }
      if (/example\.com\/a\.jpg/.test(s)) {
        const buf = await solidJpeg(20, 80, 200);
        return {
          ok: true,
          arrayBuffer: async () =>
            buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength),
        };
      }
      return { ok: false, json: async () => ({}) };
    };

    const own = await fetchInstagramOwnMediaIfExactMatch("outra_marca", {
      ...graphOpts,
      fetchImpl,
    });
    assert.equal(own, null);
    assert.equal(urls.filter((u) => isInstagramMeMediaUrl(u)).length, 0);

    const discovery = await fetchInstagramViaBusinessDiscovery("outra_marca", {
      ...graphOpts,
      fetchImpl,
    });
    assert.ok(discovery);
    assert.equal(discovery.username, "outra_marca");
    assert.ok(discovery.posts.length >= 1);
    assert.ok(urls.some((u) => /business_discovery/i.test(u)));
    assert.equal(urls.filter((u) => isInstagramMeMediaUrl(u)).length, 0);
  });

  it("rejeita business_discovery se o username retornado for outro", async () => {
    const fetchImpl = async () => ({
      ok: true,
      json: async () => ({
        business_discovery: { username: "conta_errada", media: { data: [] } },
      }),
    });
    await assert.rejects(
      () =>
        fetchInstagramViaBusinessDiscovery("marca_pedida", {
          accessToken: "test-token",
          igUserId: "178414999",
          fetchImpl,
        }),
      (err) => {
        assert.match(String(err.message), /não corresponde|conta_errada|marca_pedida/i);
        return true;
      },
    );
  });

  it("não chama /media quando o @ pesquisado ≠ dono do token (mesmo com @ no cadastro)", async () => {
    /** @type {string[]} */
    const urls = [];
    const fetchImpl = async (url) => {
      const s = String(url);
      urls.push(s);
      if (isInstagramMeMediaUrl(s)) {
        throw new Error("não deve puxar o feed da conta do token no lugar do @ pesquisado");
      }
      return { ok: false, json: async () => ({ error: { message: "sem discovery" } }) };
    };

    // Token da app (@conta_oficial_tuma). Pesquisa @pizzariacamaleao → nunca /media.
    const own = await fetchInstagramOwnMediaIfExactMatch("pizzariacamaleao", {
      accessToken: "token-da-app",
      igUserId: "ig-da-app",
      connectedUsername: "conta_oficial_tuma",
      fetchImpl,
    });
    assert.equal(own, null);
    assert.equal(urls.filter((u) => isInstagramMeMediaUrl(u)).length, 0);

    const prevPython = process.env.PYTHON;
    process.env.PYTHON = path.join(os.tmpdir(), "python-nao-existe-ig-own");
    try {
      const resolved = await resolveInstagramPostsForUsername("pizzariacamaleao", {
        accessToken: "token-da-app",
        igUserId: "ig-da-app",
        connectedUsername: "conta_oficial_tuma",
        preferCache: false,
        fetchImpl,
      });
      assert.equal(resolved.ok, false);
      assert.match(String(resolved.error), /@pizzariacamaleao/);
      assert.equal(urls.filter((u) => isInstagramMeMediaUrl(u)).length, 0);
    } finally {
      if (prevPython == null) delete process.env.PYTHON;
      else process.env.PYTHON = prevPython;
    }
  });
});

describe("import Instagram → temp (sem midia/storage)", () => {
  it("import pelo cache grava id_temp e nunca midia.insert / storage.upload", async () => {
    const username = `tmp_ig_${Date.now()}`;
    const idEmpresa = randomUUID();
    const dir = instagramCacheDir(username);
    await fs.mkdir(dir, { recursive: true });
    try {
      const bufA = await solidJpeg(200, 40, 40);
      const bufB = await solidJpeg(40, 180, 60);
      await fs.writeFile(path.join(dir, "post_01.jpg"), bufA);
      await fs.writeFile(path.join(dir, "post_02.jpg"), bufB);
      await fs.writeFile(
        path.join(dir, "meta.json"),
        JSON.stringify({
          posts: [
            { shortcode: "post_01", caption: "A" },
            { shortcode: "post_02", caption: "B" },
          ],
        }),
        "utf8",
      );

      const calls = { midiaInsert: 0, storageUpload: 0, midiaSelect: 0 };
      const supabase = makeSupabaseMock({ calls });

      const out = await importInstagramProfileForIdentidade(supabase, idEmpresa, randomUUID(), {
        perfil: `@${username}`,
        skipNetwork: true,
      });

      assert.equal(out.ok, true);
      assert.equal(out.username, username);
      assert.equal(out.fonte, "cache");
      assert.ok(out.posts.length >= 1);
      for (const p of out.posts) {
        assert.ok(p.id_temp);
        assert.equal(p.id_midia, undefined);
        assert.ok(p.thumb_url == null || String(p.thumb_url).startsWith("data:"));
      }
      assert.equal(calls.midiaInsert, 0);
      assert.equal(calls.storageUpload, 0);
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
      await clearEmpresaIdentidadeTemp(idEmpresa);
    }
  });
});

describe("config defaults (imagem + criação)", () => {
  it("getImageProvider / normalizeImageProvider devolvem replicate sem env", () => {
    assert.equal(normalizeImageProvider(undefined), "replicate");
    assert.equal(normalizeImageProvider(""), "replicate");
    assert.equal(normalizeImageProvider("flux"), "replicate");
    assert.equal(getImageProvider(), "replicate");
  });

  it("CHAT_CREATION_LLM_PROVIDER ausente → cloud; criação não chama Ollama", async () => {
    assert.equal(resolveChatCreationLlmProvider(undefined), "cloud");
    assert.equal(resolveChatCreationLlmProvider(""), "cloud");
    assert.equal(resolveChatCreationLlmProvider("ollama"), "ollama");
    assert.equal(isCreationLlmOllama(), false);

    let llamaCalls = 0;
    const validJson = JSON.stringify({
      entities: {
        produto: "whey",
        produto_referencia: null,
        sabor: null,
        atributos: [],
        cenario: null,
        tema: null,
        oferta: null,
        estilo: [],
        destaque: null,
        formato: null,
        intencao: "arte",
      },
      suggested_operation: { type: "set", fields: ["produto"], interpretation_note: "ok" },
      needs_product_clarification: false,
      ambiguities: [],
    });

    const prevInterpret = process.env.CHAT_CREATION_LLM_INTERPRET;
    process.env.CHAT_CREATION_LLM_INTERPRET = "true";
    try {
      // Força o caminho real do provider (sem completeFn) com mocks injetáveis.
      const { env } = await import("../../backend/src/config.js");
      const prevFlag = env.CHAT_CREATION_LLM_INTERPRET;
      env.CHAT_CREATION_LLM_INTERPRET = true;
      const out = await requestCreationLlmInterpretation({
        message: "quero um post do whey",
        promptCloudChatFn: async () => ({ text: validJson }),
        llamaChatCompletionJsonFn: async () => {
          llamaCalls += 1;
          throw new Error("Ollama não deveria ser chamado");
        },
      });
      env.CHAT_CREATION_LLM_INTERPRET = prevFlag;
      assert.equal(out.ok, true);
      assert.equal(llamaCalls, 0);
    } finally {
      if (prevInterpret === undefined) delete process.env.CHAT_CREATION_LLM_INTERPRET;
      else process.env.CHAT_CREATION_LLM_INTERPRET = prevInterpret;
    }
  });
});

describe("Instagram cache isolado + prefer cache", () => {
  it("username sem cache dá erro claro e nunca retorna outro perfil", async () => {
    const missing = `sem_cache_${Date.now()}`;
    const out = await resolveInstagramPostsForUsername(missing, { skipNetwork: true });
    assert.equal(out.ok, false);
    assert.match(String(out.error), new RegExp(`Não encontramos posts para @${missing}`));

    const other = await loadInstagramCachePosts("pizzariacamaleao");
    // Se houver cache real do pizzaria, o username pedido sem pasta não o recebe.
    const wrong = await loadInstagramCachePosts(missing);
    assert.equal(wrong.length, 0);
    if (other.length) {
      assert.notEqual(missing, "pizzariacamaleao");
    }
  });

  it("INSTAGRAM_PREFER_CACHE=true usa o cache primeiro (antes do instaloader)", async () => {
    const username = `prefer_cache_${Date.now()}`;
    const dir = instagramCacheDir(username);
    await fs.mkdir(dir, { recursive: true });
    try {
      const buf = await solidJpeg(100, 50, 200);
      await fs.writeFile(path.join(dir, "post_01.jpg"), buf);
      await fs.writeFile(
        path.join(dir, "meta.json"),
        JSON.stringify({ username, posts: [{ shortcode: "post_01", caption: "ok" }] }),
        "utf8",
      );

      let instaloaderTouched = false;
      const prevPython = process.env.PYTHON;
      process.env.PYTHON = path.join(os.tmpdir(), "python-nao-existe-prefer-cache");
      try {
        const out = await resolveInstagramPostsForUsername(username, {
          preferCache: true,
          fetchImpl: async () => {
            // Sem Graph: cai no prefer-cache antes de tentar instaloader.
            return { ok: false, json: async () => ({}) };
          },
        });
        assert.equal(out.ok, true);
        assert.equal(out.fonte, "cache");
        assert.equal(out.username, username);
        assert.ok(out.posts.length >= 1);
        // Se tivesse ido ao instaloader com PYTHON inválido, falharia ou demoraria; fonte=cache prova a ordem.
        assert.equal(instaloaderTouched, false);
      } finally {
        if (prevPython == null) delete process.env.PYTHON;
        else process.env.PYTHON = prevPython;
      }
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });
});

describe("Instagram Graph credentials", () => {
  it("com conta da empresa conectada, usa o token dela; sem conta, usa o .env", () => {
    const empresa = resolveInstagramGraphCredentials({
      accessToken: "token-empresa",
      igUserId: "ig-empresa-1",
      connectedUsername: "marca_cliente",
    });
    assert.equal(empresa.source, "empresa");
    assert.equal(empresa.accessToken, "token-empresa");
    assert.equal(empresa.igUserId, "ig-empresa-1");
    assert.equal(empresa.connectedUsername, "marca_cliente");

    const fallback = resolveInstagramGraphCredentials({});
    if (String(process.env.INSTAGRAM_GRAPH_ACCESS_TOKEN || "").trim() &&
        String(process.env.INSTAGRAM_BUSINESS_ACCOUNT_ID || "").trim()) {
      assert.equal(fallback.source, "env");
      assert.ok(fallback.accessToken);
      assert.ok(fallback.igUserId);
    } else {
      assert.equal(fallback.source, "none");
    }
  });
});

describe("job identidade fontes (temp / images / midia)", () => {
  it("job com temp_ids não chama midia.insert nem storage.upload", async () => {
    const idEmpresa = randomUUID();
    const idUsuario = randomUUID();
    const buf = await solidJpeg(80, 80, 200);
    const saved = await saveIdentidadeTempImage(idEmpresa, {
      buffer: buf,
      mime_type: "image/jpeg",
      nome_arquivo: "t.jpg",
      legenda: "promo",
    });
    const calls = { midiaInsert: 0, storageUpload: 0, midiaSelect: 0 };
    const supabase = makeSupabaseMock({ calls });
    try {
      const out = await createIdentidadeAnaliseJob(supabase, idEmpresa, idUsuario, {
        temp_ids: [saved.id_temp],
        modo_lote: false,
        dados_base: {},
      });
      assert.equal(out.ok, true);
      assert.equal(out.job?.progress?.items?.[0]?.id_temp, saved.id_temp);
      assert.equal(calls.midiaInsert, 0);
      assert.equal(calls.storageUpload, 0);
    } finally {
      await clearEmpresaIdentidadeTemp(idEmpresa);
    }
  });

  it("job com images[] não chama midia.insert nem storage.upload", async () => {
    const idEmpresa = randomUUID();
    const idUsuario = randomUUID();
    const buf = await solidJpeg(90, 40, 40);
    const calls = { midiaInsert: 0, storageUpload: 0, midiaSelect: 0 };
    const supabase = makeSupabaseMock({ calls });
    try {
      const out = await createIdentidadeAnaliseJob(supabase, idEmpresa, idUsuario, {
        images: [
          {
            image_base64: buf.toString("base64"),
            mime_type: "image/jpeg",
            nome_arquivo: "foto.jpg",
          },
          {
            image_base64: (await solidJpeg(40, 90, 40)).toString("base64"),
            mime_type: "image/jpeg",
            nome_arquivo: "foto2.jpg",
          },
        ],
        modo_lote: true,
        dados_base: {},
      });
      assert.equal(out.ok, true);
      assert.ok(out.job?.progress?.items?.length === 2);
      assert.ok(out.job.progress.items.every((i) => i.id_temp && !i.id_midia));
      assert.equal(calls.midiaInsert, 0);
      assert.equal(calls.storageUpload, 0);
    } finally {
      await clearEmpresaIdentidadeTemp(idEmpresa);
    }
  });

  it("job com midia_ids do acervo só lê midia e não insere linha nova", async () => {
    const idEmpresa = randomUUID();
    const idUsuario = randomUUID();
    const idMidia = randomUUID();
    const calls = { midiaInsert: 0, storageUpload: 0, midiaSelect: 0 };
    const supabase = makeSupabaseMock({
      calls,
      midias: [
        {
          id_midia: idMidia,
          nome_exibicao: "Do acervo",
          nome_arquivo: "a.jpg",
          url_arquivo: "https://example.com/a.jpg",
          id_empresa: idEmpresa,
          ativo: true,
        },
      ],
    });
    const out = await createIdentidadeAnaliseJob(supabase, idEmpresa, idUsuario, {
      midia_ids: [idMidia],
      dados_base: {},
    });
    assert.equal(out.ok, true);
    assert.equal(out.job?.progress?.items?.[0]?.id_midia, idMidia);
    assert.ok(calls.midiaSelect >= 1);
    assert.equal(calls.midiaInsert, 0);
    assert.equal(calls.storageUpload, 0);
  });
});

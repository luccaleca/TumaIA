import assert from "node:assert/strict";
import { describe, it } from "node:test";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  addCorNaPaleta,
  dadosFromPalette,
  isValidHexRrggbb,
  mergeIdentidadeAposReanalise,
  nomeAproximadoDaCor,
  PALETA_CORES_MAX,
  paletteFromDados,
  removeCorDaPaleta,
  setCorPrincipalNaPaleta,
} from "../../frontend/lib/identidadeMarcaPalette.js";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "../..");

describe("IdentidadeMarca UI — modos", () => {
  it("aba Marca: home com 2 cartões; detalhes no mesmo formulário", () => {
    const section = fs.readFileSync(
      path.join(root, "frontend/app/painel/empresa/IdentidadeMarcaSection.js"),
      "utf8",
    );
    const resultado = fs.readFileSync(
      path.join(root, "frontend/app/painel/empresa/IdentidadeMarcaResultado.js"),
      "utf8",
    );
    const instagram = fs.readFileSync(
      path.join(root, "frontend/app/painel/empresa/IdentidadeMarcaInstagramTab.js"),
      "utf8",
    );
    const marcaPage = fs.readFileSync(
      path.join(root, "frontend/app/painel/empresa/marca/page.js"),
      "utf8",
    );
    const hook = fs.readFileSync(
      path.join(root, "frontend/app/painel/empresa/useIdentidadeMarca.js"),
      "utf8",
    );

    assert.equal(section.includes("IdentidadeMarcaFotosTab"), false);
    assert.equal(section.includes("Preencher com a IA"), false);
    assert.equal(
      fs.existsSync(path.join(root, "frontend/app/painel/empresa/IdentidadeMarcaFotosTab.js")),
      false,
    );
    assert.match(section, /Preencher manualmente/);
    assert.match(section, /Analisar pelo Instagram/);
    assert.match(section, /Marca salva/);
    assert.match(section, /Ver detalhes/);
    assert.match(section, /IdentidadeMarcaResultado/);
    assert.equal(section.includes("IdentidadeMarcaProgressBar"), false);
    assert.equal(section.includes("Salvar minha marca"), false);

    assert.match(resultado, /Limpar campos da marca/);
    assert.match(resultado, /Visão geral/);
    assert.equal(resultado.includes("IdentidadeMarcaLogoField"), false);
    assert.equal(resultado.includes("papel_agente"), false);

    assert.match(instagram, /Buscar posts/);
    assert.match(instagram, /Analisar/);
    assert.match(instagram, /Lendo as imagens/);
    assert.match(instagram, /Manter suas edições/);
    assert.match(instagram, /Precisão|mais rápido|mais completo/);
    assert.match(section, /Análise em andamento|Continuar/);
    assert.equal(section.includes("Continua no servidor"), false);
    assert.equal(instagram.includes("continua no servidor"), false);

    assert.match(hook, /clearCamposSemLogo/);
    assert.match(marcaPage, /tab=marca/);
  });
});

describe("paleta de marca", () => {
  it("valida #RRGGBB e monta/desmonta paleta", () => {
    assert.equal(isValidHexRrggbb("#AABBCC"), true);
    assert.equal(isValidHexRrggbb("xyz"), false);
    const dados = dadosFromPalette(["#111111", "#222222", "#333333"], {});
    assert.equal(dados.cor_primaria, "#111111");
    assert.equal(dados.cor_secundaria, "#222222");
    assert.deepEqual(dados.cores_adicionais, ["#333333"]);
    assert.deepEqual(paletteFromDados(dados), ["#111111", "#222222", "#333333"]);
  });

  it("adiciona até o máximo e remove", () => {
    let p = [];
    const samples = ["#010101", "#020202", "#030303", "#040404", "#050505", "#060606", "#070707"];
    for (const hex of samples) p = addCorNaPaleta(p, hex);
    assert.equal(p.length, PALETA_CORES_MAX);
    p = removeCorDaPaleta(p, 0);
    assert.equal(p.length, PALETA_CORES_MAX - 1);
  });

  it("define cor principal", () => {
    const p = setCorPrincipalNaPaleta(["#111111", "#222222", "#333333"], 2);
    assert.deepEqual(p, ["#333333", "#111111", "#222222"]);
  });

  it("nomeAproximadoDaCor devolve rótulo simples", () => {
    assert.match(nomeAproximadoDaCor("#FFFFFF"), /branco/i);
    assert.ok(nomeAproximadoDaCor("#2244CC").length > 0);
  });
});

describe("mergeIdentidadeAposReanalise", () => {
  it("modo manter preserva campos editados (locked)", () => {
    const current = {
      tom_voz: "acolhedor, próximo",
      estilo_visual: "",
      cor_primaria: "#112233",
      cor_secundaria: "",
      cores_adicionais: [],
      id_midia_logo: "logo-1",
    };
    const sugestao = {
      tom_voz: "formal",
      estilo_visual: "limpo e moderno",
      cor_primaria: "#FF0000",
      cor_secundaria: "#00FF00",
      cores_adicionais: ["#0000FF"],
    };
    const out = mergeIdentidadeAposReanalise(current, sugestao, {
      mode: "manter",
      lockedFields: new Set(["tom_voz", "cor_primaria", "cor_secundaria", "cores_adicionais"]),
    });
    assert.equal(out.tom_voz, "acolhedor, próximo");
    assert.equal(out.estilo_visual, "limpo e moderno");
    assert.equal(out.cor_primaria, "#112233");
    assert.equal(out.id_midia_logo, "logo-1");
  });

  it("modo substituir troca textos/cores e mantém logo", () => {
    const current = {
      tom_voz: "acolhedor",
      cor_primaria: "#112233",
      id_midia_logo: "logo-1",
    };
    const sugestao = {
      tom_voz: "formal, direto",
      cor_primaria: "#AABBCC",
      cor_secundaria: "#DDEEFF",
    };
    const out = mergeIdentidadeAposReanalise(current, sugestao, { mode: "substituir" });
    assert.equal(out.tom_voz, "formal, direto");
    assert.equal(out.cor_primaria, "#AABBCC");
    assert.equal(out.cor_secundaria, "#DDEEFF");
    assert.equal(out.id_midia_logo, "logo-1");
  });
});

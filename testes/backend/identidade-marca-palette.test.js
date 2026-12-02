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
  it("não renderiza a aba Preencher com a IA", () => {
    const section = fs.readFileSync(
      path.join(root, "frontend/app/painel/empresa/IdentidadeMarcaSection.js"),
      "utf8",
    );
    assert.equal(section.includes("IdentidadeMarcaFotosTab"), false);
    assert.equal(section.includes("Preencher com a IA"), false);
    assert.equal(
      fs.existsSync(path.join(root, "frontend/app/painel/empresa/IdentidadeMarcaFotosTab.js")),
      false,
    );
    const resultado = fs.readFileSync(
      path.join(root, "frontend/app/painel/empresa/IdentidadeMarcaResultado.js"),
      "utf8",
    );
    assert.match(resultado, /Analisar de novo/);
    assert.match(resultado, /Salvar marca/);
    assert.match(section, /Salvar minha marca/);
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
    const before = p.length;
    p = removeCorDaPaleta(p, 0);
    assert.equal(p.length, before - 1);
  });

  it("define cor principal", () => {
    const p = setCorPrincipalNaPaleta(["#111111", "#ABCDEF"], 1);
    assert.equal(p[0], "#ABCDEF");
    assert.equal(p[1], "#111111");
  });

  it("nomeAproximadoDaCor devolve rótulo simples", () => {
    assert.match(nomeAproximadoDaCor("#000000"), /preto/i);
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

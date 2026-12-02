import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { nomeExibicaoSemExtensao } from "../../backend/src/modules/empresas/shared.js";

describe("nomeExibicaoSemExtensao", () => {
  it("remove extensão do nome de exibição e preserva nome_arquivo via fallback", () => {
    assert.equal(nomeExibicaoSemExtensao("Powerade.png"), "Powerade");
    assert.equal(nomeExibicaoSemExtensao("creatina whey.JPEG"), "creatina whey");
    assert.equal(nomeExibicaoSemExtensao(null, "produto.webp"), "produto");
    assert.equal(nomeExibicaoSemExtensao("semext"), "semext");
  });
});

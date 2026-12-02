import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { nomePastaSoftDeleted } from "../../backend/src/modules/empresas/shared.js";

describe("nomePastaSoftDeleted", () => {
  it("gera nome único por id para liberar o índice", () => {
    const id = "242c1cee-848e-4877-8af9-6ca4c8395735";
    assert.equal(nomePastaSoftDeleted(id), `__removida_${id}`);
    assert.notEqual(nomePastaSoftDeleted(id), "Promo");
  });
});

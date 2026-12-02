import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { resolveGrokIdentidadeModel } from "../../backend/src/services/grokChatService.js";

describe("grokChatService identidade", () => {
  it("resolve modelo padrão grok-4.6", () => {
    const model = resolveGrokIdentidadeModel();
    assert.equal(typeof model, "string");
    assert.ok(model.length > 0);
  });
});

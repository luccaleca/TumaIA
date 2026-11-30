import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  isPlausibleAuthPhone,
} from "../../backend/src/services/whatsappPhoneAuth.js";
import { telefonesUsuarioMatch, scoreTelefoneMatch, pickUsuarioPorTelefone } from "../../backend/src/services/whatsappUsuarioEmpresa.js";
import {
  isTelefoneUsuarioValido,
  normalizeTelefoneUsuario,
  telefoneUsuarioParaDb,
} from "../../backend/src/modules/auth/telefoneUsuario.js";
import { parseTypedDeliveryCommand } from "../../backend/src/services/chatDeliveryCommands.js";
import {
  clearAllWhatsappSessions,
  getOrCreateWhatsappSession,
} from "../../backend/src/services/whatsappSessionStore.js";

const EMPRESA_ID = "11111111-1111-4111-8111-111111111111";
const PHONE = "11999887766";

describe("telefoneUsuario", () => {
  it("normaliza para dígitos", () => {
    assert.equal(normalizeTelefoneUsuario("+55 (11) 99988-7766"), "5511999887766");
    assert.equal(normalizeTelefoneUsuario("(11) 99988-7766"), PHONE);
    assert.equal(telefoneUsuarioParaDb("(11) 99988-7766"), PHONE);
  });

  it("valida mínimo de dígitos", () => {
    assert.equal(isTelefoneUsuarioValido("11999887766"), true);
    assert.equal(isTelefoneUsuarioValido("123"), false);
  });
});

describe("isPlausibleAuthPhone", () => {
  it("aceita telefone BR e rejeita @lid", () => {
    assert.equal(isPlausibleAuthPhone("5511999887766"), true);
    assert.equal(isPlausibleAuthPhone("11999887766"), true);
    assert.equal(isPlausibleAuthPhone("169801683091677"), false);
  });
});

describe("telefonesUsuarioMatch", () => {
  it("aceita variações com/sem 55", () => {
    assert.equal(telefonesUsuarioMatch("5511999887766", "11999887766"), true);
    assert.equal(telefonesUsuarioMatch("5511888776655", PHONE), false);
  });

  it("prefere match exato quando um número é sufixo do outro", () => {
    const users = [
      { id_usuario: "a", telefone: "1111111111", nome: "curto" },
      { id_usuario: "b", telefone: "11111111111", nome: "completo" },
    ];
    const picked = pickUsuarioPorTelefone(users, "11111111111");
    assert.equal(picked?.id_usuario, "b");
    assert.ok(scoreTelefoneMatch("11111111111", "11111111111") > scoreTelefoneMatch("1111111111", "11111111111"));
  });
});

describe("chatDeliveryCommands (backend)", () => {
  it("reconhece comandos de entrega no WhatsApp", () => {
    assert.deepEqual(parseTypedDeliveryCommand("gerar imagem"), { type: "generate_image" });
    assert.deepEqual(parseTypedDeliveryCommand("publicar no instagram"), {
      type: "publish_instagram",
    });
    assert.deepEqual(parseTypedDeliveryCommand("publicar no instragram"), {
      type: "publish_instagram",
    });
    assert.deepEqual(parseTypedDeliveryCommand("publicar no insta"), {
      type: "publish_instagram",
    });
    assert.equal(parseTypedDeliveryCommand("quero um post do blush"), null);
    assert.deepEqual(parseTypedDeliveryCommand("reiniciar"), { type: "reset_session" });
    assert.deepEqual(parseTypedDeliveryCommand("reinicar"), { type: "reset_session" });
    assert.equal(parseTypedDeliveryCommand("reinicar o post"), null);
    assert.deepEqual(parseTypedDeliveryCommand("Quero alterar a lengeda"), {
      type: "adjust_caption_prompt",
    });
    assert.deepEqual(parseTypedDeliveryCommand("Quero alterar a lengeda: deixar mais curta"), {
      type: "regenerate_caption",
      instructions: "deixar mais curta",
    });
    assert.deepEqual(parseTypedDeliveryCommand("Quero alterar a legenda: deixar mais curta"), {
      type: "regenerate_caption",
      instructions: "deixar mais curta",
    });
  });
});

describe("whatsappSessionStore", () => {
  it("mantém histórico por telefone", () => {
    clearAllWhatsappSessions();
    getOrCreateWhatsappSession(PHONE, EMPRESA_ID).history.push({ role: "user", content: "oi" });
    assert.equal(getOrCreateWhatsappSession(PHONE, EMPRESA_ID).history.length, 1);
    clearAllWhatsappSessions();
  });
});

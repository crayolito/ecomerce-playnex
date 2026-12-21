/**
 * U9 — dominio puro de solicitudes: catálogo cerrado, nota, temas y
 * autorización de participantes (AC-C1..C7, AC-C12).
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  CHAT_ACTIONS,
  isChatAction,
} from "../../src/features/chat/domain/action-catalog.ts";
import { normalizeNote } from "../../src/features/chat/domain/note-policy.ts";
import {
  isChatTopic,
  validateTopic,
} from "../../src/features/chat/domain/topic-policy.ts";
import { canAccessAs } from "../../src/features/chat/domain/access-policy.ts";
import { generateOpaqueToken } from "../../src/lib/tokens/opaque-token.ts";

test("action-catalog: solo create/refund/close (sin post_message)", () => {
  assert.deepEqual([...CHAT_ACTIONS], ["create_request", "refund_request", "close_request"]);
  assert.equal(isChatAction("create_request"), true);
  assert.equal(isChatAction("post_message"), false);
  assert.equal(isChatAction("list_messages"), false);
});

test("note-policy: null/undefined OK; vacía, >280, HTML o control ⇒ inválida", () => {
  assert.deepEqual(normalizeNote(null), { ok: true, note: null });
  assert.deepEqual(normalizeNote(undefined), { ok: true, note: null });
  assert.deepEqual(normalizeNote("  hola  "), { ok: true, note: "hola" });
  assert.deepEqual(normalizeNote("x".repeat(280)), {
    ok: true,
    note: "x".repeat(280),
  });

  for (const invalid of ["", "   ", "x".repeat(281), "<b>hola</b>", "a\u0000b", "a\nb"]) {
    assert.equal(normalizeNote(invalid).ok, false, JSON.stringify(invalid));
  }
});

test("note-policy: normaliza NFC antes de medir", () => {
  // "é" compuesto (e + combining acute) vs precompuesto: ambos ≤ 280 tras NFC.
  const composed = "é".repeat(280);
  assert.equal(normalizeNote(composed).ok, true);
});

test("topic-policy: general exige sesión; manual exige pedido activo con ítem awaiting_manual", () => {
  assert.deepEqual(
    validateTopic({ topic: "general", hasSession: false, orderStatus: null, hasAwaitingManual: false }),
    { ok: false, code: "CHAT_GENERAL_REQUIRES_SESSION" },
  );
  assert.deepEqual(
    validateTopic({ topic: "general", hasSession: true, orderStatus: null, hasAwaitingManual: false }),
    { ok: true },
  );
  assert.deepEqual(
    validateTopic({
      topic: "manual_request",
      hasSession: true,
      orderStatus: "fulfilling",
      hasAwaitingManual: false,
    }),
    { ok: false, code: "CHAT_TOPIC_INVALID" },
  );
  assert.deepEqual(
    validateTopic({
      topic: "manual_request",
      hasSession: true,
      orderStatus: "fulfilling",
      hasAwaitingManual: true,
    }),
    { ok: true },
  );
  assert.deepEqual(
    validateTopic({
      topic: "manual_request",
      hasSession: false,
      orderStatus: "fulfilling",
      hasAwaitingManual: true,
    }),
    { ok: true },
  );
  assert.deepEqual(
    validateTopic({
      topic: "manual_request",
      hasSession: true,
      orderStatus: "completed",
      hasAwaitingManual: true,
    }),
    { ok: false, code: "CHAT_TOPIC_INVALID" },
  );
  assert.deepEqual(
    validateTopic({
      topic: "order_issue",
      hasSession: true,
      orderStatus: "completed",
      hasAwaitingManual: false,
    }),
    { ok: true },
  );
  assert.deepEqual(
    validateTopic({ topic: "nope", hasSession: true, orderStatus: null, hasAwaitingManual: false }),
    { ok: false, code: "CHAT_TOPIC_INVALID" },
  );
  assert.equal(isChatTopic("order_issue"), true);
});

test("chat access-policy: dueño/token/admin; ajeno y none no", () => {
  const token = generateOpaqueToken();
  const resource = { userId: "u1", accessTokenHash: token.hash };
  assert.equal(
    canAccessAs({ kind: "user", userId: "u1", role: "customer" }, resource),
    true,
  );
  assert.equal(
    canAccessAs({ kind: "user", userId: "u2", role: "customer" }, resource),
    false,
  );
  assert.equal(canAccessAs({ kind: "user", userId: "admin", role: "admin" }, resource), true);
  assert.equal(canAccessAs({ kind: "guest", token: token.plaintext }, resource), true);
  assert.equal(canAccessAs({ kind: "guest", token: "bad" }, resource), false);
  assert.equal(canAccessAs({ kind: "none" }, resource), false);
});

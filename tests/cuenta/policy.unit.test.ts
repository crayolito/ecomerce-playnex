/**
 * Políticas puras de Cuenta (sin BD): ventana de tokens y política de password.
 * Son el núcleo que mutation cubre (Stryker `mutation:cuenta`); los flujos con
 * BD se ejercitan en `runtime.integration.test.ts`.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
  validatePassword,
} from "../../src/lib/account/password-policy.ts";
import {
  USER_TOKEN_PURPOSES,
  USER_TOKEN_TTL_MS,
  expiresAtFor,
  isUserTokenLive,
  isUserTokenPurpose,
} from "../../src/lib/account/tokens/user-token-policy.ts";

test("AC-T4 política: TTL por propósito exacto (24 h verificación, 30 min reset)", () => {
  assert.equal(USER_TOKEN_TTL_MS.email_verify, 24 * 60 * 60 * 1000);
  assert.equal(USER_TOKEN_TTL_MS.password_reset, 30 * 60 * 1000);
  assert.deepEqual([...USER_TOKEN_PURPOSES].sort(), ["email_verify", "password_reset"]);

  const now = new Date("2026-01-01T00:00:00.000Z");
  assert.equal(expiresAtFor("email_verify", now).toISOString(), "2026-01-02T00:00:00.000Z");
  assert.equal(expiresAtFor("password_reset", now).toISOString(), "2026-01-01T00:30:00.000Z");
});

test("AC-T4 política: solo propósitos de la tabla son válidos", () => {
  assert.equal(isUserTokenPurpose("email_verify"), true);
  assert.equal(isUserTokenPurpose("password_reset"), true);
  assert.equal(isUserTokenPurpose("Email_Verify"), false);
  assert.equal(isUserTokenPurpose("session"), false);
  assert.equal(isUserTokenPurpose(""), false);
});

test("AC-T3/T4 política: token vivo exige propósito, no consumido, no invalidado y vencimiento estricto", () => {
  const now = new Date("2026-01-01T00:00:00.000Z");
  const live = {
    purpose: "email_verify" as const,
    consumed_at: null,
    invalidated_at: null,
    expires_at: new Date("2026-01-01T00:00:00.001Z"),
  };

  assert.equal(isUserTokenLive(live, "email_verify", now), true);
  assert.equal(isUserTokenLive(live, "password_reset", now), false, "propósito distinto");
  assert.equal(
    isUserTokenLive({ ...live, consumed_at: now.toISOString() }, "email_verify", now),
    false,
    "consumido",
  );
  assert.equal(
    isUserTokenLive({ ...live, invalidated_at: now.toISOString() }, "email_verify", now),
    false,
    "invalidado",
  );
  assert.equal(
    isUserTokenLive({ ...live, expires_at: now.toISOString() }, "email_verify", now),
    false,
    "borde expires_at == now es inválido",
  );
  assert.equal(
    isUserTokenLive(
      { ...live, expires_at: new Date("2025-12-31T23:59:59.999Z") },
      "email_verify",
      now,
    ),
    false,
    "vencido",
  );
});

test("AC-D8 política de password: 8..128 sin reglas de composición", () => {
  assert.equal(PASSWORD_MIN_LENGTH, 8);
  assert.equal(PASSWORD_MAX_LENGTH, 128);

  assert.deepEqual(validatePassword("a".repeat(7)), { ok: false, codes: ["too_short"] });
  assert.deepEqual(validatePassword(""), { ok: false, codes: ["too_short"] });
  assert.deepEqual(validatePassword("a".repeat(8)), { ok: true });
  assert.deepEqual(validatePassword("solo-letras-sin-numeros"), { ok: true });
  assert.deepEqual(validatePassword("a".repeat(128)), { ok: true });
  assert.deepEqual(validatePassword("a".repeat(129)), { ok: false, codes: ["too_long"] });
});

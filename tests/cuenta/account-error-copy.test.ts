import assert from "node:assert/strict";
import test from "node:test";
import { accountErrorCopy } from "../../src/features/cuenta/lib/account-error-copy.ts";

const MAP: Record<string, string> = {
  CURRENT_PASSWORD_INVALID: "La contraseña actual no es correcta.",
  PASSWORD_POLICY_VIOLATION:
    "La contraseña debe tener entre 8 y 128 caracteres.",
  TOKEN_INVALID: "El enlace es inválido o ya venció. Pide uno nuevo.",
  CAPTCHA_FAILED:
    "No pudimos verificar que no eres un robot. Intenta de nuevo.",
  RATE_LIMITED:
    "Hiciste demasiados intentos. Espera un momento y vuelve a probar.",
  UNAUTHENTICATED: "Tu sesión venció. Inicia sesión de nuevo.",
};

const GENERIC =
  "No pudimos completar la operación. Prueba de nuevo en unos minutos.";

test("accountErrorCopy: cada código del mapa devuelve su copy humano", () => {
  for (const [code, expected] of Object.entries(MAP)) {
    assert.equal(accountErrorCopy(code), expected, code);
    assert.notEqual(accountErrorCopy(code), GENERIC, code);
    assert.equal(accountErrorCopy(code).includes(code), false, code);
  }
});

test("accountErrorCopy: desconocido y INTERNAL_ERROR devuelven genérico", () => {
  for (const code of [undefined, "", "INTERNAL_ERROR", "NO_EXISTE", "SQLSTATE_42P01"]) {
    assert.equal(accountErrorCopy(code), GENERIC);
  }
});

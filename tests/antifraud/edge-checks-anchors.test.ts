/**
 * Anclajes del dominio puro capa B (unidad C2 del cierre APPLY-B).
 * Los mutantes Regex de FINGERPRINT_RE (edge-checks.ts:12) y DECIMAL_RE
 * (money.ts:9) están excluidos por config (`excludedMutations`), y los
 * ConditionalExpression/EqualityOperator/StringLiteral equivalentes están
 * suprimidos con pragma en el nodo. Estos casos son el respaldo determinista:
 * un cambio de regex o de borde que rompa el contrato se ve acá, no en Stryker.
 * Sin BD, sin red. Comportamiento esperado según specs/antifraude/spec.md §13
 * (allowlist charset/longitud) y §2 (dinero exacto, nunca exponente/float).
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  emailDomain,
  fingerprintSha256,
  normalizeFingerprintHeader,
} from "../../src/features/antifraud/domain/edge-checks.ts";
import {
  compareBobAmounts,
  toBob,
} from "../../src/features/antifraud/domain/money.ts";

test("C2 allowlist fingerprint: \\n y \\r\\n en el borde se recortan como OWS, no entran", () => {
  // Trim de bordes (misma semántica que los espacios ya anclados en domain.test.ts,
  // RFC 7230: el field-value no incluye whitespace de borde). El recorte no deja
  // pasar contenido smuggleado: un \n embebido corta por la allowlist (ver abajo).
  assert.equal(normalizeFingerprintHeader("abcdefghij\n"), "abcdefghij");
  assert.equal(normalizeFingerprintHeader("abcdefghij\r\n"), "abcdefghij");
  assert.equal(normalizeFingerprintHeader("\nabcdefghij"), "abcdefghij");
});

test("C2 allowlist fingerprint: \\n embebido y caracteres fuera de la allowlist → null", () => {
  // El smuggle real (\n dentro del valor) nunca pasa: el charset es ASCII acotado.
  assert.equal(normalizeFingerprintHeader("abcde\nfghij"), null);
  assert.equal(normalizeFingerprintHeader("abcde\rfghij"), null);
  for (const bad of [
    "abcdefghij!",
    "abc defghi",
    "abcde+fghi",
    "abc=defghi",
    "abcáefghi",
    "abcde\tfghi",
  ]) {
    assert.equal(normalizeFingerprintHeader(bad), null, bad);
  }
});

test("C2 allowlist fingerprint: vacío y longitud fuera de rango", () => {
  assert.equal(normalizeFingerprintHeader(""), null);
  assert.equal(normalizeFingerprintHeader("   "), null);
  assert.equal(normalizeFingerprintHeader(undefined), null);
  assert.equal(normalizeFingerprintHeader(null), null);
  assert.equal(normalizeFingerprintHeader("a".repeat(7)), null); // < mínimo (8)
  assert.equal(normalizeFingerprintHeader("a".repeat(8)), "a".repeat(8));
  assert.equal(normalizeFingerprintHeader("a".repeat(128)), "a".repeat(128));
  assert.equal(normalizeFingerprintHeader("a".repeat(129)), null); // > máximo (128)
});

test("C2 hash SHA-256: hex de 64, estable y sensible a la entrada", () => {
  const h = fingerprintSha256("abcdefghij");
  assert.match(h, /^[0-9a-f]{64}$/);
  assert.equal(h, fingerprintSha256("abcdefghij"));
  assert.notEqual(h, fingerprintSha256("abcdefghij".concat("x")));
});

test("C2 dinero: regex de parseo rechaza exponente, negativo, coma y bordes incompletos", () => {
  // Montos y tasas viajan como string decimal exacto de DB; nunca float/exponente.
  for (const bad of ["1e5", "1E5", "-1", "1,5", "1.", ".5", "1.2.3", "abc", ""]) {
    assert.throws(
      () => compareBobAmounts(bad, "1.00"),
      /decimal inválido/,
      bad,
    );
  }
  // Sin tasa numérica (incluye "-1") toBob hace fail-closed con null, no lanza.
  assert.equal(toBob({ amount: "100.00", currency: "USD", frozenRate: "-1" }), null);
  assert.equal(toBob({ amount: "100.00", currency: "USD", frozenRate: "1e5" }), null);
});

test("C2 dinero: espacios de borde se normalizan (trim), igual que en AC-S7", () => {
  assert.equal(compareBobAmounts(" 1 ", "1.00"), 0);
  assert.equal(toBob({ amount: " 1 ", currency: "BOB", frozenRate: null }), "1.00");
});

test("C2 dinero: cola de 3+ decimales parsea y compara exacto (sin float)", () => {
  // "1.234" es un Decimal válido; la comparación exacta no pierde la cola.
  // 1.234 > 1.230 → positivo; el docstring de compareBobAmounts lo define así.
  assert.equal(compareBobAmounts("1.234", "1.23"), 1);
  assert.equal(compareBobAmounts("1.23", "1.234"), -1);
  assert.equal(compareBobAmounts("1.234", "1.234"), 0);
  assert.equal(compareBobAmounts("1.2340", "1.234"), 0); // escala distinta, mismo valor
});

test("C2 emailDomain: 'user@' y '@dominio' devuelven null explícito; dominio válido pasa", () => {
  assert.equal(emailDomain("user@"), null); // @ final → dominio vacío
  assert.equal(emailDomain("@dominio"), null); // @ inicial → sin parte local
  assert.equal(emailDomain("user@dominio"), "dominio");
  assert.equal(emailDomain("User@Dominio.COM"), "dominio.com");
});

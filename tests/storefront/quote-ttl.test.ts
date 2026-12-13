/**
 * AC-MR-18: un quote de más de 5 minutos no sirve para pagar; la UI re-cotiza.
 * Se prueba el reloj puro del hook sin montar React.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { QUOTE_TTL_MS, isQuoteExpired } from "../../src/features/checkout/lib/use-checkout-quote.ts";

test("el quote vence exactamente a los 5 minutos", () => {
  const fetchedAt = 1_000_000;
  assert.equal(isQuoteExpired(fetchedAt, fetchedAt), false);
  assert.equal(isQuoteExpired(fetchedAt, fetchedAt + QUOTE_TTL_MS - 1), false);
  assert.equal(isQuoteExpired(fetchedAt, fetchedAt + QUOTE_TTL_MS), true);
  assert.equal(isQuoteExpired(fetchedAt, fetchedAt + QUOTE_TTL_MS + 1), true);
});

test("QUOTE_TTL_MS son 5 minutos", () => {
  assert.equal(QUOTE_TTL_MS, 5 * 60 * 1000);
});

/**
 * U5/T16 — countdown del QR con reloj inyectado (AC-SF-13): sin `Date.now()` internos.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  computeRemainingSeconds,
  formatRemaining,
  isPaymentExpired,
} from "../../src/features/order-confirmation/lib/expiry-countdown.ts";

const NOW = Date.parse("2026-12-10T12:00:00.000Z");
const iso = (offsetSeconds: number) =>
  new Date(NOW + offsetSeconds * 1000).toISOString();

test("segundos restantes desde expires_at y reloj inyectado", () => {
  assert.equal(computeRemainingSeconds(iso(1200), NOW), 1200);
  assert.equal(computeRemainingSeconds(iso(1), NOW), 1);
  assert.equal(computeRemainingSeconds(iso(0), NOW), 0);
  assert.equal(computeRemainingSeconds(iso(-1), NOW), 0);
  assert.equal(computeRemainingSeconds(iso(-3600), NOW), 0);
});

test("sin vencimiento o fecha ilegible: 0 y no vencido (no se inventa estado)", () => {
  assert.equal(computeRemainingSeconds(null, NOW), 0);
  assert.equal(computeRemainingSeconds("no-es-fecha", NOW), 0);
  assert.equal(isPaymentExpired(null, NOW), false);
  assert.equal(isPaymentExpired("no-es-fecha", NOW), false);
});

test("vencimiento: exacto en el instante, después sí", () => {
  assert.equal(isPaymentExpired(iso(1), NOW), false);
  assert.equal(isPaymentExpired(iso(0), NOW), true);
  assert.equal(isPaymentExpired(iso(-5), NOW), true);
});

test("formatRemaining: MM:SS con relleno y suelo en 0", () => {
  assert.equal(formatRemaining(1347), "22:27");
  assert.equal(formatRemaining(9), "00:09");
  assert.equal(formatRemaining(60), "01:00");
  assert.equal(formatRemaining(0), "00:00");
  assert.equal(formatRemaining(-30), "00:00");
  assert.equal(formatRemaining(Number.NaN), "00:00");
});

test("el reloj no se lee adentro: el mismo input da el mismo output", () => {
  const expiresAt = iso(600);
  assert.equal(computeRemainingSeconds(expiresAt, NOW), 600);
  assert.equal(computeRemainingSeconds(expiresAt, NOW), 600);
  assert.equal(computeRemainingSeconds(expiresAt, NOW + 100_000), 500);
});

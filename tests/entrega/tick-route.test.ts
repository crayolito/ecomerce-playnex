/**
 * U5 — tick dedicado (AC-S1/AC-S2): Bearer timing-safe, 401 tipado y lock propio
 * distinto del tick de Antifraude. No toca BD cuando la auth falla.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { POST } from "../../src/app/api/internal/jobs/fulfillment-tick/route.ts";
import { FULFILLMENT_TICK_LOCK_KEY } from "../../src/features/entrega/infra/advisory-lock.ts";
import { FRAUD_TICK_LOCK_KEY } from "../../src/features/antifraud/application/fraud-tick.ts";

function request(authorization?: string): Request {
  return new Request("http://localhost/api/internal/jobs/fulfillment-tick", {
    method: "POST",
    headers: authorization ? { authorization } : {},
  });
}

test("tick: sin Bearer devuelve 401 INTERNAL_TICK_UNAUTHORIZED", async () => {
  process.env.CRON_SECRET = "super-secret";
  const res = await POST(request());
  assert.equal(res.status, 401);
  const body = await res.json();
  assert.equal(body.code, "INTERNAL_TICK_UNAUTHORIZED");
  assert.equal(JSON.stringify(body).includes("super-secret"), false);
});

test("tick: Bearer incorrecto → 401; sin CRON_SECRET en el servidor → 503 (D-5)", async () => {
  process.env.CRON_SECRET = "super-secret";
  delete process.env.CRON_SECRET_PREVIOUS;
  const wrong = await POST(request("Bearer nope"));
  assert.equal(wrong.status, 401);
  assert.equal((await wrong.json()).code, "INTERNAL_TICK_UNAUTHORIZED");

  delete process.env.CRON_SECRET;
  const missing = await POST(request("Bearer super-secret"));
  assert.equal(missing.status, 503);
  assert.equal((await missing.json()).code, "INTERNAL_TICK_NOT_CONFIGURED");
});

test("tick: advisory lock propio, distinto del de Antifraude", () => {
  assert.notEqual(FULFILLMENT_TICK_LOCK_KEY, FRAUD_TICK_LOCK_KEY);
  assert.equal(Number.isInteger(FULFILLMENT_TICK_LOCK_KEY), true);
});

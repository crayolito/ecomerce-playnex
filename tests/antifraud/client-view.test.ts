/**
 * AC-C1/C2: la vista del comprador nunca expone score, señales, razones,
 * releaseAt ni fingerprint; «Procesando» solo en paid + demora/retención.
 */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, test } from "node:test";
import type { Pool, PoolClient } from "pg";
import {
  ensureSchemaOnce,
  isHappyPathAvailable,
  openHarnessPool,
  resolveTestDatabaseUrl,
  withTestTransaction,
} from "../../scripts/pg-test-harness.mjs";
import {
  clientOrderView,
  loadClientOrderView,
} from "../../src/features/antifraud/client/order-view.ts";
import { processOrderPaid } from "../../src/features/antifraud/application/process-order-paid.ts";

let sharedPool: Pool | null = null;

async function testPool(): Promise<Pool> {
  if (!sharedPool) {
    const url = resolveTestDatabaseUrl();
    assert.ok(url);
    ensureSchemaOnce(url);
    sharedPool = await openHarnessPool(url);
  }
  return sharedPool;
}

after(async () => {
  if (sharedPool) await sharedPool.end();
});

async function seedPaidOrder(c: PoolClient): Promise<string> {
  const created = await c.query<{ id: string }>(
    `INSERT INTO orders (
       guest_email, buyer_type, status, currency, subtotal, discount_total,
       total, price_audience, fx_rate_to_bob, paid_at
     ) VALUES ($1, 'guest', 'paid', 'BOB', 100, 0, 100, 'client', 6.960000, now())
     RETURNING id`,
    [`client-${randomUUID()}@test.local`],
  );
  return created.rows[0].id;
}

test("AC-C2 paid + retención sin resolución → «Procesando»", () => {
  const view = clientOrderView({
    orderStatus: "paid",
    assessmentKind: "assessment",
    assessmentOutcome: "retencion",
    hasResolution: false,
  });
  assert.deepEqual(view, { state: "procesando", label: "Procesando" });
});

test("AC-C2 paid + demora sin resolución → «Procesando»", () => {
  const view = clientOrderView({
    orderStatus: "paid",
    assessmentKind: "assessment",
    assessmentOutcome: "demora",
    hasResolution: false,
  });
  assert.equal(view.label, "Procesando");
});

test("AC-C2 resuelto (approved) deja de mostrar «Procesando»", () => {
  const view = clientOrderView({
    orderStatus: "paid",
    assessmentKind: "assessment",
    assessmentOutcome: "retencion",
    hasResolution: true,
  });
  assert.deepEqual(view, { state: "listo", label: "En preparación" });
});

test("AC-C2 normal / skipped / cancelado no muestran «Procesando»", () => {
  for (const facts of [
    {
      orderStatus: "paid",
      assessmentKind: "assessment" as const,
      assessmentOutcome: "normal" as const,
      hasResolution: false,
    },
    {
      orderStatus: "paid",
      assessmentKind: "skipped" as const,
      assessmentOutcome: null,
      hasResolution: false,
    },
    {
      orderStatus: "cancelled",
      assessmentKind: "assessment" as const,
      assessmentOutcome: "retencion" as const,
      hasResolution: false,
    },
  ]) {
    assert.equal(clientOrderView(facts).label, "En preparación");
  }
});

test("AC-C2 assessment_failed → «Procesando»", () => {
  const view = clientOrderView({
    orderStatus: "paid",
    assessmentKind: "assessment_failed",
    assessmentOutcome: "retencion",
    hasResolution: false,
  });
  assert.equal(view.label, "Procesando");
});

test("AC-C1 vista desde BD solo trae state/label (cero score o señales)", async (t) => {
  if (!isHappyPathAvailable()) {
    t.skip("playnex_test no disponible");
    return;
  }
  await withTestTransaction(await testPool(), async (c) => {
    await c.query(
      `UPDATE fraud_settings
       SET enabled = true, high_value_threshold_bob = 500,
           manual_review_threshold_bob = 2000,
           high_value_threshold_usd = 72, manual_review_threshold_usd = 300,
           score_delay_at = 0, score_hold_at = 20
       WHERE id = true`,
    );
    const orderId = await seedPaidOrder(c);
    await processOrderPaid(c, { orderId, paymentId: null });

    const view = await loadClientOrderView(c, orderId);
    assert.ok(view);
    assert.deepEqual(Object.keys(view).sort(), ["label", "state"]);
    assert.equal(view.label, "Procesando");
    const serialized = JSON.stringify(view);
    for (const forbidden of ["score", "signal", "reason", "releaseAt", "fingerprint"]) {
      assert.ok(!serialized.toLowerCase().includes(forbidden.toLowerCase()));
    }
  });
});

test("AC-C1 pedido sin decisión → vista neutra", async (t) => {
  if (!isHappyPathAvailable()) {
    t.skip("playnex_test no disponible");
    return;
  }
  await withTestTransaction(await testPool(), async (c) => {
    const orderId = await seedPaidOrder(c);
    const view = await loadClientOrderView(c, orderId);
    assert.deepEqual(view, { state: "listo", label: "En preparación" });
  });
});

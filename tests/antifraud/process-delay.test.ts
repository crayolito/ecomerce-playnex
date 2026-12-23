/**
 * AC-G3: liberación por demora vencida (`delay_released`) idempotente.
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
import { processDelayRelease } from "../../src/features/antifraud/application/process-delay.ts";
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
    [`delay-${randomUUID()}@test.local`],
  );
  return created.rows[0].id;
}

async function enableDelayBand(c: PoolClient): Promise<void> {
  await c.query(
    `UPDATE fraud_settings
     SET enabled = true,
         high_value_threshold_bob = 500,
         manual_review_threshold_bob = 2000,
         high_value_threshold_usd = 72,
         manual_review_threshold_usd = 300,
         score_delay_at = 0,
         score_hold_at = 51
     WHERE id = true`,
  );
}

test("AC-G3 demora vencida → delay_released + release (via delay)", async (t) => {
  if (!isHappyPathAvailable()) {
    t.skip("playnex_test no disponible");
    return;
  }
  await withTestTransaction(await testPool(), async (c) => {
    await enableDelayBand(c);
    const orderId = await seedPaidOrder(c);

    const assessed = await processOrderPaid(c, { orderId, paymentId: null });
    assert.equal(assessed.status, "assessed");
    if (assessed.status !== "assessed") return;
    assert.equal(assessed.outcome, "demora");

    const out = await processDelayRelease(c, { orderId, paymentId: null });
    assert.equal(out.status, "released");

    const decision = await c.query<{ kind: string }>(
      `SELECT kind FROM fraud_decisions
       WHERE order_id = $1 AND kind = 'delay_released'`,
      [orderId],
    );
    assert.equal(decision.rows.length, 1);

    const job = await c.query<{ payload: { via: string }; status: string }>(
      `SELECT payload, status FROM jobs WHERE dedup_key = $1`,
      [`order.release:${orderId}`],
    );
    assert.equal(job.rows.length, 1);
    assert.equal(job.rows[0].payload.via, "delay");
    assert.equal(job.rows[0].status, "pending");
  });
});

test("AC-G4 segundo delay release → noop already_resolved", async (t) => {
  if (!isHappyPathAvailable()) {
    t.skip("playnex_test no disponible");
    return;
  }
  await withTestTransaction(await testPool(), async (c) => {
    await enableDelayBand(c);
    const orderId = await seedPaidOrder(c);
    await processOrderPaid(c, { orderId, paymentId: null });

    await processDelayRelease(c, { orderId, paymentId: null });
    const second = await processDelayRelease(c, { orderId, paymentId: null });
    assert.deepEqual(second, { status: "noop", reason: "already_resolved" });

    const releases = await c.query(`SELECT 1 FROM jobs WHERE dedup_key = $1`, [
      `order.release:${orderId}`,
    ]);
    assert.equal(releases.rows.length, 1);
  });
});

test("AC-G3 evaluación normal no libera por demora", async (t) => {
  if (!isHappyPathAvailable()) {
    t.skip("playnex_test no disponible");
    return;
  }
  await withTestTransaction(await testPool(), async (c) => {
    await c.query(
      `UPDATE fraud_settings
       SET enabled = true, high_value_threshold_bob = 500, manual_review_threshold_bob = 2000,
           high_value_threshold_usd = 72, manual_review_threshold_usd = 300
       WHERE id = true`,
    );
    const orderId = await seedPaidOrder(c);
    await processOrderPaid(c, { orderId, paymentId: null });

    const out = await processDelayRelease(c, { orderId, paymentId: null });
    assert.deepEqual(out, { status: "noop", reason: "not_delayed" });
  });
});

test("pedido cancelado no libera por demora", async (t) => {
  if (!isHappyPathAvailable()) {
    t.skip("playnex_test no disponible");
    return;
  }
  await withTestTransaction(await testPool(), async (c) => {
    await enableDelayBand(c);
    const orderId = await seedPaidOrder(c);
    await processOrderPaid(c, { orderId, paymentId: null });
    await c.query(`UPDATE orders SET status = 'cancelled' WHERE id = $1`, [orderId]);

    const out = await processDelayRelease(c, { orderId, paymentId: null });
    assert.deepEqual(out, { status: "noop", reason: "not_paid" });
  });
});

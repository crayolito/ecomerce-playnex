/**
 * Gate `order.paid` en BD (APPLY-A/A2): idempotencia AC-G4, fail-closed AC-G1,
 * motor apagado AC-G2 y salidas (`order.release` / `fraud.delay` / retención).
 * Solo corre contra `playnex_test` local (:5433); sin BD se auto-gatea.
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
  AssessmentRetryError,
  markAssessmentFailed,
  processOrderPaid,
} from "../../src/features/antifraud/application/process-order-paid.ts";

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

async function seedPaidOrder(
  c: PoolClient,
  input: { total?: string; currency?: "BOB" | "USD" } = {},
): Promise<string> {
  const created = await c.query<{ id: string }>(
    `INSERT INTO orders (
       guest_email, buyer_type, status, currency, subtotal, discount_total,
       total, price_audience, fx_rate_to_bob, paid_at
     ) VALUES ($1, 'guest', 'paid', $2, $3::numeric, 0, $3::numeric, 'client', 6.960000, now())
     RETURNING id`,
    [
      `fraud-${randomUUID()}@test.local`,
      input.currency ?? "BOB",
      input.total ?? "100.00",
    ],
  );
  return created.rows[0].id;
}

async function countJobs(c: PoolClient, orderId: string, type: string) {
  const result = await c.query<{ n: number; run_at: string | null }>(
    `SELECT count(*)::int AS n, min(run_at)::text AS run_at
     FROM jobs WHERE dedup_key = $1 AND type = $2`,
    [`${type}:${orderId}`, type],
  );
  return result.rows[0];
}

test("AC-G2 motor apagado → decisión skipped + release, y reintento no duplica", async (t) => {
  if (!isHappyPathAvailable()) {
    t.skip("playnex_test no disponible");
    return;
  }
  await withTestTransaction(await testPool(), async (c) => {
    await c.query(`UPDATE fraud_settings SET enabled = false WHERE id = true`);
    const orderId = await seedPaidOrder(c);

    const first = await processOrderPaid(c, { orderId, paymentId: null });
    assert.equal(first.status, "skipped_disabled");

    const decision = await c.query<{ kind: string; outcome: string }>(
      `SELECT kind, outcome FROM fraud_decisions WHERE order_id = $1`,
      [orderId],
    );
    assert.equal(decision.rows.length, 1);
    assert.equal(decision.rows[0].kind, "skipped");
    assert.equal(decision.rows[0].outcome, "normal");

    const jobs = await countJobs(c, orderId, "order.release");
    assert.equal(jobs.n, 1, "un solo order.release");

    const second = await processOrderPaid(c, { orderId, paymentId: null });
    assert.deepEqual(second, { status: "noop", reason: "already_assessed" });
    assert.equal((await countJobs(c, orderId, "order.release")).n, 1);
  });
});

test("AC-G1 pedido limpio con motor prendido → normal + release", async (t) => {
  if (!isHappyPathAvailable()) {
    t.skip("playnex_test no disponible");
    return;
  }
  await withTestTransaction(await testPool(), async (c) => {
    await c.query(`UPDATE fraud_settings SET enabled = true, high_value_threshold_bob = 500, manual_review_threshold_bob = 2000, high_value_threshold_usd = 72, manual_review_threshold_usd = 300 WHERE id = true`);
    const orderId = await seedPaidOrder(c);

    const out = await processOrderPaid(c, { orderId, paymentId: null });
    assert.equal(out.status, "assessed");
    if (out.status !== "assessed") return;
    assert.equal(out.outcome, "normal");
    assert.equal(out.released, true);

    const decision = await c.query<{ kind: string; outcome: string; amount_bob: string }>(
      `SELECT kind, outcome, amount_bob::text AS amount_bob
       FROM fraud_decisions WHERE order_id = $1`,
      [orderId],
    );
    assert.equal(decision.rows[0].kind, "assessment");
    assert.equal(decision.rows[0].outcome, "normal");
    assert.equal(decision.rows[0].amount_bob, "100.00");

    assert.equal((await countJobs(c, orderId, "order.release")).n, 1);
    assert.equal((await countJobs(c, orderId, "fraud.delay")).n, 0);
  });
});

test("AC-G3 banda media → fraud.delay con run_at = paidAt + delay, sin release", async (t) => {
  if (!isHappyPathAvailable()) {
    t.skip("playnex_test no disponible");
    return;
  }
  await withTestTransaction(await testPool(), async (c) => {
    await c.query(
      `UPDATE fraud_settings
       SET enabled = true, high_value_threshold_bob = 500, manual_review_threshold_bob = 2000, high_value_threshold_usd = 72, manual_review_threshold_usd = 300, score_delay_at = 0, score_hold_at = 51, delay_minutes = 45
       WHERE id = true`,
    );
    const orderId = await seedPaidOrder(c);
    const now = new Date();

    const out = await processOrderPaid(c, { orderId, paymentId: null, now });
    assert.equal(out.status, "assessed");
    if (out.status !== "assessed") return;
    assert.equal(out.outcome, "demora");
    assert.equal(out.delayed, true);
    assert.equal(out.released, false);

    assert.equal((await countJobs(c, orderId, "order.release")).n, 0);
    const delay = await c.query<{ run_at: string; payload: { orderId: string } }>(
      `SELECT run_at::text AS run_at, payload FROM jobs
       WHERE dedup_key = $1 AND type = 'fraud.delay'`,
      [`fraud.delay:${orderId}`],
    );
    assert.equal(delay.rows.length, 1);
    assert.equal(delay.rows[0].payload.orderId, orderId);
    const runAt = new Date(delay.rows[0].run_at).getTime();
    assert.ok(Math.abs(runAt - (now.getTime() + 45 * 60_000)) < 5_000);
  });
});

test("AC-G3 banda alta → retención sin jobs", async (t) => {
  if (!isHappyPathAvailable()) {
    t.skip("playnex_test no disponible");
    return;
  }
  await withTestTransaction(await testPool(), async (c) => {
    await c.query(
      `UPDATE fraud_settings SET enabled = true, high_value_threshold_bob = 500, manual_review_threshold_bob = 2000, high_value_threshold_usd = 72, manual_review_threshold_usd = 300, score_delay_at = 0, score_hold_at = 20 WHERE id = true`,
    );
    const orderId = await seedPaidOrder(c);

    const out = await processOrderPaid(c, { orderId, paymentId: null });
    assert.equal(out.status, "assessed");
    if (out.status !== "assessed") return;
    assert.equal(out.outcome, "retencion");
    assert.equal(out.released, false);
    assert.equal((await countJobs(c, orderId, "order.release")).n, 0);
    assert.equal((await countJobs(c, orderId, "fraud.delay")).n, 0);
  });
});

test("AC-G1 settings ausente → AssessmentRetryError y nada liberado", async (t) => {
  if (!isHappyPathAvailable()) {
    t.skip("playnex_test no disponible");
    return;
  }
  await withTestTransaction(await testPool(), async (c) => {
    const orderId = await seedPaidOrder(c);
    await c.query(`DELETE FROM fraud_settings WHERE id = true`);

    await assert.rejects(
      () => processOrderPaid(c, { orderId, paymentId: null }),
      (err: unknown) =>
        err instanceof AssessmentRetryError && err.code === "SETTINGS_MISSING",
    );
    assert.equal((await countJobs(c, orderId, "order.release")).n, 0);
    assert.equal((await countJobs(c, orderId, "fraud.delay")).n, 0);
    const decisions = await c.query(`SELECT 1 FROM fraud_decisions WHERE order_id = $1`, [
      orderId,
    ]);
    assert.equal(decisions.rows.length, 0);
  });
});

test("AC-G4 pedido con release encolado no se re-evalúa", async (t) => {
  if (!isHappyPathAvailable()) {
    t.skip("playnex_test no disponible");
    return;
  }
  await withTestTransaction(await testPool(), async (c) => {
    await c.query(`UPDATE fraud_settings SET enabled = true, high_value_threshold_bob = 500, manual_review_threshold_bob = 2000, high_value_threshold_usd = 72, manual_review_threshold_usd = 300 WHERE id = true`);
    const orderId = await seedPaidOrder(c);
    await c.query(
      `INSERT INTO jobs (queue, type, payload, dedup_key)
       VALUES ('fulfillment', 'order.release', $1::jsonb, $2)`,
      [JSON.stringify({ orderId }), `order.release:${orderId}`],
    );

    const out = await processOrderPaid(c, { orderId, paymentId: null });
    assert.deepEqual(out, { status: "noop", reason: "release_enqueued" });
    assert.equal((await countJobs(c, orderId, "order.release")).n, 1);
  });
});

test("AC-G1 agotar reintentos → assessment_failed (retención, sin release)", async (t) => {
  if (!isHappyPathAvailable()) {
    t.skip("playnex_test no disponible");
    return;
  }
  await withTestTransaction(await testPool(), async (c) => {
    const orderId = await seedPaidOrder(c);

    assert.equal(
      await markAssessmentFailed(c, {
        orderId,
        paymentId: null,
        code: "CURRENCY_RATE_MISSING",
      }),
      true,
    );
    const decision = await c.query<{ kind: string; outcome: string; reason: string }>(
      `SELECT kind, outcome, reason FROM fraud_decisions WHERE order_id = $1`,
      [orderId],
    );
    assert.equal(decision.rows[0].kind, "assessment_failed");
    assert.equal(decision.rows[0].outcome, "retencion");
    assert.equal(decision.rows[0].reason, "CURRENCY_RATE_MISSING");
    assert.equal((await countJobs(c, orderId, "order.release")).n, 0);

    assert.equal(
      await markAssessmentFailed(c, {
        orderId,
        paymentId: null,
        code: "CURRENCY_RATE_MISSING",
      }),
      false,
    );
    const again = await c.query(`SELECT 1 FROM fraud_decisions WHERE order_id = $1`, [
      orderId,
    ]);
    assert.equal(again.rows.length, 1);
  });
});

test("AC-S5 BD: pedido USD usa umbrales USD y pedido BOB histórico usa umbrales BOB", async (t) => {
  if (!isHappyPathAvailable()) {
    t.skip("playnex_test no disponible");
    return;
  }
  await withTestTransaction(await testPool(), async (c) => {
    await c.query(
      `UPDATE fraud_settings
          SET enabled = true,
              high_value_threshold_usd = 100,
              manual_review_threshold_usd = 120,
              high_value_threshold_bob = 50000,
              manual_review_threshold_bob = 60000
        WHERE id = true`,
    );

    const usdOrder = await seedPaidOrder(c, { currency: "USD", total: "120.00" });
    const usdOut = await processOrderPaid(c, { orderId: usdOrder, paymentId: null });
    assert.equal(usdOut.status, "assessed");
    if (usdOut.status !== "assessed") return;
    assert.equal(usdOut.outcome, "retencion");
    assert.equal(usdOut.released, false);
    assert.equal(usdOut.delayed, false);
    const usdDecision = await c.query<{
      outcome: string;
      currency: string;
      amount_bob: string;
      signal_codes: string[];
    }>(
      `SELECT outcome, currency, amount_bob::text AS amount_bob, signal_codes
         FROM fraud_decisions WHERE order_id = $1`,
      [usdOrder],
    );
    assert.equal(usdDecision.rows[0].outcome, "retencion");
    assert.equal(usdDecision.rows[0].currency, "USD");
    assert.equal(usdDecision.rows[0].amount_bob, "835.20");
    assert.ok(usdDecision.rows[0].signal_codes.includes("HIGH_VALUE"));
    assert.ok(usdDecision.rows[0].signal_codes.includes("MANUAL_REVIEW_AMOUNT"));
    assert.equal((await countJobs(c, usdOrder, "order.release")).n, 0);
    assert.equal((await countJobs(c, usdOrder, "fraud.delay")).n, 0);

    const bobOrder = await seedPaidOrder(c, { currency: "BOB", total: "120.00" });
    const bobOut = await processOrderPaid(c, { orderId: bobOrder, paymentId: null });
    assert.equal(bobOut.status, "assessed");
    if (bobOut.status !== "assessed") return;
    assert.equal(bobOut.outcome, "normal");
    assert.equal(bobOut.released, true);
    const bobDecision = await c.query<{ signal_codes: string[] }>(
      `SELECT signal_codes FROM fraud_decisions WHERE order_id = $1`,
      [bobOrder],
    );
    assert.equal(bobDecision.rows[0].signal_codes.includes("HIGH_VALUE"), false);
    assert.equal(bobDecision.rows[0].signal_codes.includes("MANUAL_REVIEW_AMOUNT"), false);
  });
});

test("pedido no paid → noop (no evalúa ni libera)", async (t) => {
  if (!isHappyPathAvailable()) {
    t.skip("playnex_test no disponible");
    return;
  }
  await withTestTransaction(await testPool(), async (c) => {
    const orderId = await seedPaidOrder(c);
    await c.query(`UPDATE orders SET status = 'cancelled' WHERE id = $1`, [orderId]);

    const out = await processOrderPaid(c, { orderId, paymentId: null });
    assert.deepEqual(out, { status: "noop", reason: "not_paid" });
    assert.equal((await countJobs(c, orderId, "order.release")).n, 0);
  });
});

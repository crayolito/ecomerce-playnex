/**
 * AC-TCK1/TCK2: el tick del antifraude drena solo sus colas
 * (`post_payment/order.paid`, `fraud/fraud.delay`), toma advisory lock propio
 * y respeta el presupuesto. No consume `fulfillment`.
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
  FRAUD_TICK_LOCK_KEY,
  runFraudTick,
} from "../../src/features/antifraud/application/fraud-tick.ts";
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

type FraudTickDb = Parameters<typeof runFraudTick>[0]["db"];

/** `db` con BEGIN/COMMIT/ROLLBACK → savepoints para no romper la TX del test. */
function savepointDb(c: PoolClient): FraudTickDb {
  const wrapper = {
    query: (text: string, params?: unknown[]) => {
      if (text === "BEGIN") return c.query("SAVEPOINT fraud_tick");
      if (text === "COMMIT") return c.query("RELEASE SAVEPOINT fraud_tick");
      if (text === "ROLLBACK") return c.query("ROLLBACK TO SAVEPOINT fraud_tick");
      return c.query(text, params);
    },
    release: () => {},
  };
  return {
    connect: async () => wrapper as unknown as PoolClient,
    query: (text: string, params?: unknown[]) => c.query(text, params),
  } as unknown as FraudTickDb;
}

async function seedPaidOrder(c: PoolClient): Promise<string> {
  const created = await c.query<{ id: string }>(
    `INSERT INTO orders (
       guest_email, buyer_type, status, currency, subtotal, discount_total,
       total, price_audience, fx_rate_to_bob, paid_at
     ) VALUES ($1, 'guest', 'paid', 'BOB', 100, 0, 100, 'client', 6.960000, now())
     RETURNING id`,
    [`tick-${randomUUID()}@test.local`],
  );
  return created.rows[0].id;
}

async function enableEngine(c: PoolClient): Promise<void> {
  await c.query(
    `UPDATE fraud_settings
     SET enabled = true, high_value_threshold_bob = 500, manual_review_threshold_bob = 2000,
         high_value_threshold_usd = 72, manual_review_threshold_usd = 300
     WHERE id = true`,
  );
}

async function enqueuePaidJob(c: PoolClient, orderId: string, maxAttempts = 8) {
  await c.query(
    `INSERT INTO jobs (queue, type, payload, dedup_key, max_attempts)
     VALUES ('post_payment', 'order.paid', $1::jsonb, $2, $3)`,
    [JSON.stringify({ orderId, paymentId: null }), `order.paid:${orderId}`, maxAttempts],
  );
}

test("AC-TCK1 tick drena order.paid y encola release", async (t) => {
  if (!isHappyPathAvailable()) {
    t.skip("playnex_test no disponible");
    return;
  }
  await withTestTransaction(await testPool(), async (c) => {
    await c.query(`UPDATE jobs SET run_at = now() + interval '1 day'
                   WHERE status = 'pending' AND queue IN ('post_payment', 'fraud')`);
    await enableEngine(c);
    const orderId = await seedPaidOrder(c);
    await enqueuePaidJob(c, orderId);

    const out = await runFraudTick({
      db: savepointDb(c),
      workerId: `w-${randomUUID().slice(0, 6)}`,
    });

    assert.equal(out.locked, true);
    assert.equal(out.claimed, 1);
    assert.equal(out.assessed, 1);
    assert.equal(out.released, 1);

    const job = await c.query<{ status: string; attempts: number }>(
      `SELECT status, attempts FROM jobs WHERE dedup_key = $1`,
      [`order.paid:${orderId}`],
    );
    assert.equal(job.rows[0].status, "done");
    assert.equal(job.rows[0].attempts, 1);

    const release = await c.query(`SELECT 1 FROM jobs WHERE dedup_key = $1`, [
      `order.release:${orderId}`,
    ]);
    assert.equal(release.rows.length, 1);
  });
});

test("AC-TCK2 tick no consume fulfillment ni checkout", async (t) => {
  if (!isHappyPathAvailable()) {
    t.skip("playnex_test no disponible");
    return;
  }
  await withTestTransaction(await testPool(), async (c) => {
    await c.query(`UPDATE jobs SET run_at = now() + interval '1 day'
                   WHERE status = 'pending' AND queue IN ('post_payment', 'fraud')`);
    const orderId = await seedPaidOrder(c);
    await c.query(
      `INSERT INTO jobs (queue, type, payload, dedup_key)
       VALUES ('fulfillment', 'order.release', $1::jsonb, $2)`,
      [JSON.stringify({ orderId }), `order.release:${orderId}`],
    );
    await c.query(
      `INSERT INTO jobs (queue, type, payload, dedup_key)
       VALUES ('checkout', 'order.expire', $1::jsonb, $2)`,
      [JSON.stringify({ orderId }), `order.expire:${orderId}`],
    );

    const out = await runFraudTick({
      db: savepointDb(c),
      workerId: `w-${randomUUID().slice(0, 6)}`,
    });
    assert.equal(out.claimed, 0);

    const untouched = await c.query<{ queue: string; status: string }>(
      `SELECT queue, status FROM jobs WHERE dedup_key IN ($1, $2) ORDER BY queue`,
      [`order.release:${orderId}`, `order.expire:${orderId}`],
    );
    assert.equal(untouched.rows.length, 2);
    for (const row of untouched.rows) assert.equal(row.status, "pending");
  });
});

test("AC-TCK2 advisory lock ocupado → tick no procesa", async (t) => {
  if (!isHappyPathAvailable()) {
    t.skip("playnex_test no disponible");
    return;
  }
  const pool = await testPool();
  await withTestTransaction(pool, async (c) => {
    await enableEngine(c);
    const orderId = await seedPaidOrder(c);
    await enqueuePaidJob(c, orderId);

    const other = await pool.connect();
    try {
      const got = await other.query<{ got: boolean }>(
        `SELECT pg_try_advisory_lock($1) AS got`,
        [FRAUD_TICK_LOCK_KEY],
      );
      assert.equal(got.rows[0].got, true);

      const out = await runFraudTick({
        db: savepointDb(c),
        workerId: `w-${randomUUID().slice(0, 6)}`,
      });
      assert.equal(out.locked, false);
      assert.equal(out.claimed, 0);
    } finally {
      await other.query(`SELECT pg_advisory_unlock($1)`, [FRAUD_TICK_LOCK_KEY]);
      other.release();
    }
  });
});

test("AC-G1 evaluación imposible al agotar intentos → assessment_failed, sin release", async (t) => {
  if (!isHappyPathAvailable()) {
    t.skip("playnex_test no disponible");
    return;
  }
  await withTestTransaction(await testPool(), async (c) => {
    await c.query(`UPDATE jobs SET run_at = now() + interval '1 day'
                   WHERE status = 'pending' AND queue IN ('post_payment', 'fraud')`);
    const orderId = await seedPaidOrder(c);
    await enqueuePaidJob(c, orderId, 1);
    await c.query(`DELETE FROM fraud_settings WHERE id = true`);

    const out = await runFraudTick({
      db: savepointDb(c),
      workerId: `w-${randomUUID().slice(0, 6)}`,
    });
    assert.equal(out.claimed, 1);
    assert.equal(out.failed, 1);
    assert.equal(out.released, 0);

    const decision = await c.query<{ kind: string; outcome: string }>(
      `SELECT kind, outcome FROM fraud_decisions WHERE order_id = $1`,
      [orderId],
    );
    assert.equal(decision.rows[0].kind, "assessment_failed");
    assert.equal(decision.rows[0].outcome, "retencion");

    const job = await c.query<{ status: string }>(
      `SELECT status FROM jobs WHERE dedup_key = $1`,
      [`order.paid:${orderId}`],
    );
    assert.equal(job.rows[0].status, "done");

    const release = await c.query(`SELECT 1 FROM jobs WHERE dedup_key = $1`, [
      `order.release:${orderId}`,
    ]);
    assert.equal(release.rows.length, 0);
  });
});

test("AC-G3 fraud.delay vencido libera y cierra el job", async (t) => {
  if (!isHappyPathAvailable()) {
    t.skip("playnex_test no disponible");
    return;
  }
  await withTestTransaction(await testPool(), async (c) => {
    await c.query(`UPDATE jobs SET run_at = now() + interval '1 day'
                   WHERE status = 'pending' AND queue IN ('post_payment', 'fraud')`);
    await c.query(
      `UPDATE fraud_settings
       SET enabled = true, high_value_threshold_bob = 500,
           manual_review_threshold_bob = 2000,
           high_value_threshold_usd = 72, manual_review_threshold_usd = 300,
           score_delay_at = 0, score_hold_at = 51
       WHERE id = true`,
    );
    const orderId = await seedPaidOrder(c);
    const assessed = await processOrderPaid(c, { orderId, paymentId: null });
    assert.equal(assessed.status === "assessed" && assessed.outcome, "demora");

    await c.query(
      `UPDATE jobs SET run_at = now() - interval '1 minute' WHERE dedup_key = $1`,
      [`fraud.delay:${orderId}`],
    );

    const out = await runFraudTick({
      db: savepointDb(c),
      workerId: `w-${randomUUID().slice(0, 6)}`,
    });
    assert.equal(out.claimed, 1);
    assert.equal(out.released, 1);

    const delayJob = await c.query<{ status: string }>(
      `SELECT status FROM jobs WHERE dedup_key = $1`,
      [`fraud.delay:${orderId}`],
    );
    assert.equal(delayJob.rows[0].status, "done");

    const released = await c.query<{ payload: { via: string } }>(
      `SELECT payload FROM jobs WHERE dedup_key = $1`,
      [`order.release:${orderId}`],
    );
    assert.equal(released.rows[0].payload.via, "delay");
  });
});

test("AC-TCK1 job con run_at futuro no se claima", async (t) => {
  if (!isHappyPathAvailable()) {
    t.skip("playnex_test no disponible");
    return;
  }
  await withTestTransaction(await testPool(), async (c) => {
    await c.query(`UPDATE jobs SET run_at = now() + interval '1 day'
                   WHERE status = 'pending' AND queue IN ('post_payment', 'fraud')`);
    await enableEngine(c);
    const orderId = await seedPaidOrder(c);
    await c.query(
      `INSERT INTO jobs (queue, type, payload, dedup_key, run_at)
       VALUES ('post_payment', 'order.paid', $1::jsonb, $2, now() + interval '1 hour')`,
      [JSON.stringify({ orderId }), `order.paid:${orderId}`],
    );

    const out = await runFraudTick({
      db: savepointDb(c),
      workerId: `w-${randomUUID().slice(0, 6)}`,
    });
    assert.equal(out.claimed, 0);
  });
});

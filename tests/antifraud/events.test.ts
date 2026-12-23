/**
 * AC-P1/P2 (eventos): `antifraud_events` es append-only, no guarda PII y el
 * payload de jobs solo lleva ids.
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
import { insertAntifraudEvent } from "../../src/features/antifraud/data/events.ts";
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
    [`events-${randomUUID()}@test.local`],
  );
  return created.rows[0].id;
}

test("AC-P2 antifraud_events rechaza UPDATE y DELETE", async (t) => {
  if (!isHappyPathAvailable()) {
    t.skip("playnex_test no disponible");
    return;
  }
  await withTestTransaction(await testPool(), async (c) => {
    await c.query("SAVEPOINT ev");
    await insertAntifraudEvent(c, {
      kind: "rejected",
      signalCode: "REJECTED",
      meta: { orderId: randomUUID() },
    });
    await assert.rejects(() => c.query(`UPDATE antifraud_events SET kind = 'x'`), /append-only|forbid|mutation/i);
    await c.query("ROLLBACK TO SAVEPOINT ev");
  });
});

test("AC-P2 antifraud_events rechaza DELETE", async (t) => {
  if (!isHappyPathAvailable()) {
    t.skip("playnex_test no disponible");
    return;
  }
  await withTestTransaction(await testPool(), async (c) => {
    await c.query("SAVEPOINT ev2");
    await insertAntifraudEvent(c, {
      kind: "approved",
      signalCode: "APPROVED",
      meta: { orderId: randomUUID() },
    });
    await assert.rejects(() => c.query(`DELETE FROM antifraud_events`), /append-only|forbid|mutation/i);
    await c.query("ROLLBACK TO SAVEPOINT ev2");
  });
});

test("AC-P1 meta con email/IP/hash se rechaza antes de escribir", async (t) => {
  if (!isHappyPathAvailable()) {
    t.skip("playnex_test no disponible");
    return;
  }
  await withTestTransaction(await testPool(), async (c) => {
    for (const key of ["email", "clientIp", "fingerprintHash"]) {
      await assert.rejects(
        () =>
          insertAntifraudEvent(c, {
            kind: "skipped",
            signalCode: "SKIPPED",
            meta: { [key]: "x" },
          }),
        /prohibido/,
      );
    }
    const rows = await c.query(`SELECT 1 FROM antifraud_events WHERE signal_code = 'SKIPPED'`);
    assert.equal(rows.rows.length, 0);
  });
});

test("AC-P1 decisiones y eventos no tienen columnas de PII; jobs solo ids", async (t) => {
  if (!isHappyPathAvailable()) {
    t.skip("playnex_test no disponible");
    return;
  }
  await withTestTransaction(await testPool(), async (c) => {
    for (const table of ["fraud_decisions", "antifraud_events"]) {
      const cols = await c.query<{ column_name: string }>(
        `SELECT column_name FROM information_schema.columns
         WHERE table_schema = 'public' AND table_name = $1`,
        [table],
      );
      const names = cols.rows.map((row) => row.column_name);
      for (const forbidden of ["email", "guest_email", "ip", "created_ip", "fingerprint", "user_agent"]) {
        assert.ok(!names.includes(forbidden), `${table} no debe tener ${forbidden}`);
      }
    }

    await c.query(
      `UPDATE fraud_settings
       SET enabled = true, high_value_threshold_bob = 500,
           manual_review_threshold_bob = 2000,
           high_value_threshold_usd = 72, manual_review_threshold_usd = 300,
           score_delay_at = 0, score_hold_at = 51
       WHERE id = true`,
    );
    const orderId = await seedPaidOrder(c);
    await processOrderPaid(c, { orderId, paymentId: null });

    const job = await c.query<{ payload: Record<string, unknown> }>(
      `SELECT payload FROM jobs WHERE dedup_key = $1`,
      [`fraud.delay:${orderId}`],
    );
    const payload = job.rows[0].payload;
    assert.deepEqual(Object.keys(payload).sort(), ["decisionId", "orderId", "paymentId"]);
  });
});

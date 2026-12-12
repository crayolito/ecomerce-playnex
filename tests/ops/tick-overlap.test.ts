/**
 * U13 — carrera real N=2 sobre BD real (AC-OPS12/29). Nada de locks
 * pre-tomados: dos corridas arrancan en el mismo tick del event loop y el
 * servidor decide. Un solo efecto por ítem.
 */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import type { Pool } from "pg";
import {
  ensureSchemaOnce,
  isHappyPathAvailable,
  openHarnessPool,
  resolveTestDatabaseUrl,
} from "../../scripts/pg-test-harness.mjs";
import { runRefundEmailTick } from "../../src/features/checkout/lib/email/refund-state-email.ts";
import type {
  SendResult,
  TransactionalEmailPort,
} from "../../src/features/checkout/lib/email/transactional-email.ts";
import { runFraudTick } from "../../src/features/antifraud/application/fraud-tick.ts";
import { runFulfillmentTick } from "../../src/features/entrega/infra/tick.ts";
import { runProviderTick } from "../../src/features/vemper/infra/tick.ts";

const hasDb = isHappyPathAvailable();

let pool: Pool | null = null;
let refundId: string | null = null;

before(async () => {
  if (!hasDb) return;
  const url = resolveTestDatabaseUrl();
  assert.ok(url);
  ensureSchemaOnce(url);
  pool = await openHarnessPool(url);
});

after(async () => {
  if (pool) {
    if (refundId) {
      await pool.query(`DELETE FROM jobs WHERE dedup_key LIKE $1`, [`refund:${refundId}:%`]);
    }
    await pool.end();
  }
});

function countingPort(sent: string[]): TransactionalEmailPort {
  return {
    async send(message) {
      sent.push(message.idempotencyKey);
      const result: SendResult = { ok: true, providerMessageId: null };
      return result;
    },
  };
}

async function seedRefundEmailJob(key: string): Promise<void> {
  assert.ok(pool && refundId);
  await pool.query(
    `INSERT INTO jobs (queue, type, payload, status, run_at, attempts, max_attempts, dedup_key)
     VALUES ('email', 'pagos.refund_state', $1::jsonb, 'pending', now(), 0, 8, $2)`,
    [
      JSON.stringify({
        template: "pagos.refund_state",
        to: "cliente@test.local",
        refundId,
        status: "done",
      }),
      key,
    ],
  );
}

test("AC-OPS29: email-tick concurrente sobre el mismo dedup_key ⇒ un solo envío", { skip: !hasDb }, async () => {
  assert.ok(pool);
  refundId = randomUUID();
  const dedupKey = `refund:${refundId}:done`;
  await seedRefundEmailJob(dedupKey);

  const sentA: string[] = [];
  const sentB: string[] = [];
  const [a, b] = await Promise.all([pool.connect(), pool.connect()]);
  try {
    const [runA, runB] = await Promise.all([
      runRefundEmailTick({ db: a, emailPort: countingPort(sentA), workerId: "race-a" }),
      runRefundEmailTick({ db: b, emailPort: countingPort(sentB), workerId: "race-b" }),
    ]);
    assert.equal(sentA.length + sentB.length, 1);
    assert.ok(runA.claimed + runB.claimed >= 1);
  } finally {
    a.release();
    b.release();
  }

  const row = await pool.query<{ status: string; attempts: number }>(
    `SELECT status, attempts FROM jobs WHERE dedup_key = $1`,
    [dedupKey],
  );
  assert.equal(row.rows[0].status, "done");
  assert.equal(row.rows[0].attempts, 1);
});

test("AC-OPS12/29: fraud-tick concurrente ⇒ una sola corrida toma el lock", { skip: !hasDb }, async () => {
  assert.ok(pool);
  const results = await Promise.all([
    runFraudTick({ db: pool, workerId: "race-fraud-a" }),
    runFraudTick({ db: pool, workerId: "race-fraud-b" }),
  ]);
  assert.equal(results.filter((run) => run.locked).length, 1);
});

test("AC-OPS12/29: fulfillment-tick concurrente ⇒ una sola corrida toma el lock", { skip: !hasDb }, async () => {
  assert.ok(pool);
  const results = await Promise.all([
    runFulfillmentTick({ db: pool, workerId: "race-ful-a" }),
    runFulfillmentTick({ db: pool, workerId: "race-ful-b" }),
  ]);
  assert.equal(results.filter((run) => run.locked).length, 1);
});

test("AC-OPS29: mismo proveedor ⇒ una corrida; proveedores distintos ⇒ ambas", { skip: !hasDb }, async () => {
  assert.ok(pool);
  const same = await Promise.all([
    runProviderTick({ db: pool, provider: "ops_race", correlationId: "r1" }),
    runProviderTick({ db: pool, provider: "ops_race", correlationId: "r2" }),
  ]);
  assert.equal(same.filter((run) => run.locked).length, 1);

  const different = await Promise.all([
    runProviderTick({ db: pool, provider: "ops_race_a", correlationId: "r3" }),
    runProviderTick({ db: pool, provider: "ops_race_b", correlationId: "r4" }),
  ]);
  assert.equal(different.filter((run) => run.locked).length, 2);
});

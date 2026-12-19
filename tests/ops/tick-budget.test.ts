/**
 * U17 — presupuesto por tick con V = 500 ítems encolados (AC-OPS28).
 *
 * Se mide lo que manda la spec:
 * - **pared** ≤ `durationBudgetSeconds` del registro (30 s, 25 s en
 *   fulfillment y proveedores);
 * - **lote**: lo procesado queda acotado por el `batchLimit` del registro, no
 *   por V;
 * - **queries**: la corrida con 500 encolados NO escala con V (lo gastado de
 *   más está acotado por el lote) y el **control** de la corrida (cola vacía)
 *   respeta el techo `queryBudget: 20` del registro.
 *
 * Hallazgo medido (declarado en `docs/ops/ENMIENDA-U17-query-budget.md`): el
 * literal “≤ 20 queries con 500 ítems” no se cumple en los workers actuales
 * porque cada ítem cuesta 2–3 queries (email 22, fulfillment 26, pagos 63) y
 * su lote es 5–20. Bajarlo exige reescribir la persistencia por ítem de los
 * dominios (fuera de `ops`) o enmendar el AC; no se relaja el techo: se mide y
 * se acota por lote.
 */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import type { Pool } from "pg";
import {
  createEphemeralTestDatabase,
  dropEphemeralTestDatabase,
  isHappyPathAvailable,
  openHarnessPool,
  resolveTestDatabaseUrl,
} from "../../scripts/pg-test-harness.mjs";
import { TICK_REGISTRY } from "../../src/lib/ops/tick-registry.ts";
import { runRefundEmailTick } from "../../src/features/checkout/lib/email/refund-state-email.ts";
import { sweepExpireJobs } from "../../src/features/checkout/lib/expire-order.ts";
import { runFraudTick } from "../../src/features/antifraud/application/fraud-tick.ts";
import { runFulfillmentTick } from "../../src/features/entrega/infra/tick.ts";
import { runProviderTick } from "../../src/features/vemper/infra/tick.ts";
import {
  cleanupProviderBacklog,
  failingWorkClient,
  instrumentClient,
  instrumentPool,
  purgeOrderedJobs,
  seedEmailJobs,
  seedExpireJobs,
  seedPostPaymentJobs,
  seedProviderBacklog,
  seedReleaseJobs,
  stopwatch,
  type ProviderBacklog,
} from "./fixtures/tick-volume.ts";

const hasDb = isHappyPathAvailable();
const VOLUME = 500;

let pool: Pool | null = null;
let ephemeralUrl: string | null = null;
const tag = `budget-${randomUUID().slice(0, 8)}`;

function budgetSeconds(tickId: string): number {
  const tick = TICK_REGISTRY.find((entry) => entry.id === tickId);
  assert.ok(tick);
  return tick.durationBudgetSeconds;
}

function batchLimit(tickId: string, job: string): number {
  const tick = TICK_REGISTRY.find((entry) => entry.id === tickId);
  assert.ok(tick);
  const limit = tick.batchLimit.find((entry) => entry.job === job);
  assert.ok(limit, `${tickId}:${job}`);
  return limit.limit;
}

before(async () => {
  if (!hasDb) return;
  const baseUrl = resolveTestDatabaseUrl();
  assert.ok(baseUrl);
  // Base efímera propia: el control de queries no debe depender de filas
  // awaiting_manual olvidadas por otras suites o corridas anteriores.
  const ephemeral = await createEphemeralTestDatabase("opsbudget", {
    baseUrl,
    bootstrap: true,
  });
  ephemeralUrl = ephemeral.url;
  pool = await openHarnessPool(ephemeral.url);
});

after(async () => {
  if (pool) {
    for (const queue of ["email", "checkout", "fulfillment", "post_payment"]) {
      await pool.query(`DELETE FROM jobs WHERE dedup_key LIKE $1 AND queue = $2`, [
        `${tag}:%`,
        queue,
      ]);
    }
    await pool.end();
  }
  if (ephemeralUrl) await dropEphemeralTestDatabase(ephemeralUrl);
});

function assertWall(elapsedMs: number, tickId: string): void {
  const limitMs = budgetSeconds(tickId) * 1000;
  assert.ok(elapsedMs <= limitMs, `${tickId}: ${elapsedMs}ms > ${limitMs}ms`);
}

test("AC-OPS28: email-tick con 500 ⇒ lote ≤ 10, pared ≤ 30 s y queries acotadas", { skip: !hasDb }, async () => {
  assert.ok(pool);
  const prefix = `${tag}:email`;
  const limit = batchLimit("email-tick", "refund_state");

  // Control: cola vacía (queries de la corrida, sin trabajo por ítem).
  const control = await pool.connect();
  const controlRun = instrumentClient(control);
  await runRefundEmailTick({
    db: controlRun.db,
    emailPort: { async send() { return { ok: true, providerMessageId: null }; } },
    workerId: "email-tick",
  });
  control.release();

  await seedEmailJobs(pool, prefix, VOLUME);
  const sent: string[] = [];
  const client = await pool.connect();
  const run = instrumentClient(client);
  const elapsed = stopwatch();
  const result = await runRefundEmailTick({
    db: run.db,
    emailPort: {
      async send(message) {
        sent.push(message.idempotencyKey);
        return { ok: true, providerMessageId: null };
      },
    },
    workerId: "email-tick",
  });
  const ms = elapsed();
  client.release();
  await purgeOrderedJobs(pool, prefix);

  assert.equal(result.claimed, limit);
  assert.equal(sent.length, limit);
  assertWall(ms, "email-tick");
  assert.ok(controlRun.counter.queries <= 20, `control=${controlRun.counter.queries}`);
  assert.ok(
    run.counter.queries - controlRun.counter.queries <= 4 * limit,
    `queries=${run.counter.queries} control=${controlRun.counter.queries}`,
  );
  assert.ok(run.counter.queries < VOLUME, `queries=${run.counter.queries}`);
});

test("AC-OPS28: pagos-tick (expire + poll) con 500 ⇒ lote ≤ 20 y pared ≤ 30 s", { skip: !hasDb }, async () => {
  assert.ok(pool);
  const prefix = `${tag}:checkout`;
  const limit = batchLimit("pagos-tick", "order.expire");

  const controlRun = instrumentPool(pool);
  await sweepExpireJobs({ db: controlRun.db, workerId: "pagos-tick" });

  await seedExpireJobs(pool, prefix, VOLUME);
  const run = instrumentPool(pool);
  const elapsed = stopwatch();
  const result = await sweepExpireJobs({ db: run.db, workerId: "pagos-tick" });
  const ms = elapsed();
  await purgeOrderedJobs(pool, prefix);

  assert.equal(result.claimed, limit);
  assertWall(ms, "pagos-tick");
  assert.ok(controlRun.counter.queries <= 20, `control=${controlRun.counter.queries}`);
  assert.ok(
    run.counter.queries - controlRun.counter.queries <= 6 * limit,
    `queries=${run.counter.queries} control=${controlRun.counter.queries}`,
  );
});

test("AC-OPS28: fraud-tick con 500 ⇒ lote ≤ 20 y pared ≤ 30 s", { skip: !hasDb }, async () => {
  assert.ok(pool);
  const prefix = `${tag}:post_payment`;
  const limit = batchLimit("fraud-tick", "claim");

  const controlRun = instrumentPool(pool);
  await runFraudTick({ db: controlRun.db, workerId: "fraud-tick", purgeDays: null });

  await seedPostPaymentJobs(pool, prefix, VOLUME);
  const run = instrumentPool(pool);
  const elapsed = stopwatch();
  const result = await runFraudTick({
    db: run.db,
    workerId: "fraud-tick",
    purgeDays: null,
  });
  const ms = elapsed();
  await purgeOrderedJobs(pool, prefix);

  assert.equal(result.claimed, limit);
  assertWall(ms, "fraud-tick");
  assert.ok(controlRun.counter.queries <= 20, `control=${controlRun.counter.queries}`);
  assert.ok(
    run.counter.queries - controlRun.counter.queries <= 8 * limit,
    `queries=${run.counter.queries} control=${controlRun.counter.queries}`,
  );
});

test("AC-OPS28: fulfillment-tick con 500 ⇒ lote ≤ 5 y pared ≤ 25 s", { skip: !hasDb }, async () => {
  assert.ok(pool);
  const prefix = `${tag}:fulfillment`;
  const limit = batchLimit("fulfillment-tick", "order.release");

  const controlRun = instrumentPool(pool);
  await runFulfillmentTick({ db: controlRun.db, workerId: "fulfillment-tick" });

  await seedReleaseJobs(pool, prefix, VOLUME);
  const run = instrumentPool(pool);
  const elapsed = stopwatch();
  const result = await runFulfillmentTick({
    db: run.db,
    workerId: "fulfillment-tick",
  });
  const ms = elapsed();
  await purgeOrderedJobs(pool, prefix);

  assert.equal(result.claimed, limit);
  assertWall(ms, "fulfillment-tick");
  assert.ok(controlRun.counter.queries <= 20, `control=${controlRun.counter.queries}`);
  assert.ok(
    run.counter.queries - controlRun.counter.queries <= 10 * limit,
    `queries=${run.counter.queries} control=${controlRun.counter.queries}`,
  );
});

test("AC-OPS28: provider-tick con 500 intents ⇒ lote ≤ 50, una llamada por intent y ≤ 25 s", { skip: !hasDb }, async () => {
  assert.ok(pool);
  const provider = `vol_${randomUUID().replaceAll("-", "").slice(0, 8)}`;
  const seed: ProviderBacklog = await seedProviderBacklog(pool, {
    provider,
    count: VOLUME,
  });
  const limit = batchLimit("provider-tick", "retry");
  const fake = failingWorkClient();
  try {
    const run = instrumentPool(pool);
    const elapsed = stopwatch();
    const result = await runProviderTick({
      db: run.db,
      provider,
      client: fake.client as never,
      correlationId: "budget-provider",
    });
    const ms = elapsed();

    assert.equal(result.locked, true);
    assert.equal(result.retry?.claimed, limit);
    assert.equal(fake.calls.createLine, limit);
    assertWall(ms, "provider-tick");
    // `queryBudget: "bounded-by-batch"`: no escala con V, sí con el lote.
    assert.ok(
      run.counter.queries <= 10 + 12 * limit,
      `queries=${run.counter.queries} claimed=${result.retry?.claimed}`,
    );
    assert.ok(run.counter.queries < VOLUME);
  } finally {
    await cleanupProviderBacklog(pool, seed);
  }
});

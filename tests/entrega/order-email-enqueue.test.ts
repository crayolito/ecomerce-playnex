/**
 * U-15 / AC-EM-15/16/17 (parte outbox): dedup idempotente y criterio de disparo
 * derivado de `order_items`. Nivel 3 contra `playnex_test`.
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
  ORDER_EMAIL_QUEUE,
  insertOrderEmailJob,
  orderEmailDedupKey,
} from "../../src/features/entrega/data/email-jobs.ts";
import {
  maybeEnqueueAutomaticReady,
  maybeEnqueueManualPending,
} from "../../src/features/entrega/application/maybe-enqueue-order-email.ts";

const SENTINEL = "SENTINEL-CREDENCIAL-NO-VIAJA-AL-CORREO";
const hasDb = isHappyPathAvailable();
let sharedPool: Pool | null = null;

async function pool(): Promise<Pool> {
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

async function seedVariant(c: PoolClient, type: "own_stock" | "manual_chat"): Promise<string> {
  const productId = randomUUID();
  await c.query(
    `INSERT INTO products (id, title, slug, status) VALUES ($1, $2, $3, 'active')`,
    [productId, `P ${productId}`, `p-${productId}`],
  );
  const variantId = randomUUID();
  await c.query(
    `INSERT INTO product_variants
       (id, product_id, name, fulfillment_type, price_mode, list_price, is_enabled)
     VALUES ($1, $2, 'v', $3, 'fixed', 10, true)`,
    [variantId, productId, type],
  );
  return variantId;
}

async function seedOrder(c: PoolClient): Promise<string> {
  const id = randomUUID();
  const userId = randomUUID();
  await c.query(
    `INSERT INTO users (id, email, password_hash, role) VALUES ($1, $2, 'x', 'customer')`,
    [userId, `u-${userId}@test.local`],
  );
  await c.query(
    `INSERT INTO orders
       (id, user_id, buyer_type, status, price_audience, fx_rate_to_bob,
        subtotal, total, paid_at)
     VALUES ($1, $2, 'customer', 'paid', 'client', 1, 10, 10, now())`,
    [id, userId],
  );
  return id;
}

async function seedItem(
  c: PoolClient,
  input: {
    orderId: string;
    type: "own_stock" | "manual_chat";
    status: string;
    inputData?: Record<string, unknown>;
  },
): Promise<string> {
  const variantId = await seedVariant(c, input.type);
  const id = randomUUID();
  await c.query(
    `INSERT INTO order_items
       (id, order_id, variant_id, product_title, variant_name, fulfillment_type,
        quantity, list_price, unit_price, line_total, fulfillment_status, input_data)
     VALUES ($1, $2, $3, 'Producto', 'Variante', $4, 1, 10, 10, 10, $5, $6::jsonb)`,
    [id, input.orderId, variantId, input.type, input.status, JSON.stringify(input.inputData ?? {})],
  );
  return id;
}

type JobRow = {
  queue: string;
  type: string;
  payload: Record<string, unknown>;
  dedup_key: string | null;
  status: string;
};

async function jobsFor(c: PoolClient, dedupKey: string): Promise<JobRow[]> {
  const result = await c.query<JobRow>(
    `SELECT queue, type, payload, dedup_key, status FROM jobs WHERE dedup_key = $1 ORDER BY id`,
    [dedupKey],
  );
  return result.rows;
}

test("insertOrderEmailJob: dedup parcial y payload sin PII ni token", { skip: !hasDb }, async () => {
  const p = await pool();
  await withTestTransaction(p, async (c) => {
    const orderId = await seedOrder(c);
    const input = { event: "pedido.manual_pendiente" as const, orderId };

    assert.equal(await insertOrderEmailJob(c, input), true);
    assert.equal(await insertOrderEmailJob(c, input), false);

    const key = orderEmailDedupKey(input.event, orderId);
    const jobs = await jobsFor(c, key);
    assert.equal(jobs.length, 1);
    assert.equal(jobs[0]!.queue, ORDER_EMAIL_QUEUE);
    assert.equal(jobs[0]!.type, "pedido.manual_pendiente");
    assert.deepEqual(jobs[0]!.payload, { event: "pedido.manual_pendiente", orderId });
    assert.equal(JSON.stringify(jobs).includes(SENTINEL), false);

    // Todo acá es sentinel-only: no hay `to`, ni `template`, ni content.
    assert.deepEqual(Object.keys(jobs[0]!.payload).sort(), ["event", "orderId"]);

    // `done` deja de ocupar `uq_jobs_dedup`: re-encolar es correcto.
    await c.query(`UPDATE jobs SET status = 'done', finished_at = now() WHERE dedup_key = $1`, [key]);
    assert.equal(await insertOrderEmailJob(c, input), true);

    // ... y `dead` también.
    await c.query(`UPDATE jobs SET status = 'dead', finished_at = now() WHERE dedup_key = $1`, [key]);
    assert.equal(await insertOrderEmailJob(c, input), true);
    assert.equal((await jobsFor(c, key)).length, 3);
  });
});

test("maybeEnqueueManualPending: solo manuales en awaiting_manual", { skip: !hasDb }, async () => {
  const p = await pool();
  await withTestTransaction(p, async (c) => {
    const manualOrder = await seedOrder(c);
    await seedItem(c, { orderId: manualOrder, type: "manual_chat", status: "awaiting_manual" });
    assert.equal(await maybeEnqueueManualPending(c, manualOrder), true);
    assert.equal(await maybeEnqueueManualPending(c, manualOrder), false);

    const deliveredManual = await seedOrder(c);
    await seedItem(c, { orderId: deliveredManual, type: "manual_chat", status: "delivered" });
    assert.equal(await maybeEnqueueManualPending(c, deliveredManual), false);

    const automaticOnly = await seedOrder(c);
    await seedItem(c, { orderId: automaticOnly, type: "own_stock", status: "delivered" });
    assert.equal(await maybeEnqueueManualPending(c, automaticOnly), false);
  });
});

test("maybeEnqueueAutomaticReady: todos delivered, sin cancelados ni fallas", { skip: !hasDb }, async () => {
  const p = await pool();
  await withTestTransaction(p, async (c) => {
    const ready = await seedOrder(c);
    await seedItem(c, { orderId: ready, type: "own_stock", status: "delivered" });
    assert.equal(await maybeEnqueueAutomaticReady(c, ready), true);
    assert.equal(await maybeEnqueueAutomaticReady(c, ready), false);

    const pending = await seedOrder(c);
    await seedItem(c, { orderId: pending, type: "own_stock", status: "delivered" });
    await seedItem(c, { orderId: pending, type: "own_stock", status: "pending" });
    assert.equal(await maybeEnqueueAutomaticReady(c, pending), false);

    const failed = await seedOrder(c);
    await seedItem(c, { orderId: failed, type: "own_stock", status: "delivered" });
    await seedItem(c, { orderId: failed, type: "own_stock", status: "failed" });
    assert.equal(await maybeEnqueueAutomaticReady(c, failed), false);

    const cancelled = await seedOrder(c);
    await seedItem(c, { orderId: cancelled, type: "own_stock", status: "delivered" });
    await seedItem(c, { orderId: cancelled, type: "own_stock", status: "cancelled" });
    assert.equal(await maybeEnqueueAutomaticReady(c, cancelled), false);

    const manualOnly = await seedOrder(c);
    await seedItem(c, { orderId: manualOnly, type: "manual_chat", status: "awaiting_manual" });
    assert.equal(await maybeEnqueueAutomaticReady(c, manualOnly), false);
  });
});

test("pedido mixto: un job de cada evento", { skip: !hasDb }, async () => {
  const p = await pool();
  await withTestTransaction(p, async (c) => {
    const orderId = await seedOrder(c);
    await seedItem(c, { orderId, type: "manual_chat", status: "awaiting_manual" });
    await seedItem(c, { orderId, type: "own_stock", status: "delivered", inputData: { code: SENTINEL } });

    assert.equal(await maybeEnqueueManualPending(c, orderId), true);
    assert.equal(await maybeEnqueueAutomaticReady(c, orderId), true);

    const rows = await c.query<JobRow>(
      `SELECT queue, type, payload, dedup_key, status FROM jobs WHERE dedup_key LIKE $1 ORDER BY id`,
      [`email:%:${orderId}`],
    );
    assert.deepEqual(
      rows.rows.map((row) => [row.type, row.dedup_key]),
      [
        ["pedido.manual_pendiente", `email:pedido.manual_pendiente:${orderId}`],
        ["pedido.automatico_listo", `email:pedido.automatico_listo:${orderId}`],
      ],
    );
    assert.equal(JSON.stringify(rows.rows).includes(SENTINEL), false);
  });
});

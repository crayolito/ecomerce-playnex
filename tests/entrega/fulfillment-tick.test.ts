/**
 * U21 — tests propios de `runFulfillmentTick` (AC-OPS40, deuda 1 cerrada).
 * Sin tocar `src/features/entrega/infra/**`: los 5 caminos se ejercitan sobre
 * BD real con los locks y el presupuesto del tick tal como están.
 */
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import type { Pool } from "pg";
import {
  ensureSchemaOnce,
  isHappyPathAvailable,
  openHarnessPool,
  resolveTestDatabaseUrl,
} from "../../scripts/pg-test-harness.mjs";
import { FULFILLMENT_TICK_LIMIT, runFulfillmentTick } from "../../src/features/entrega/infra/tick.ts";
import { sealContent } from "../../src/features/entrega/infra/keyring.ts";
import { unavailableProviderPort } from "../../src/features/entrega/ports/provider-fulfillment-port.ts";

const hasDb = isHappyPathAvailable();
const KEY = randomBytes(32);
process.env.PLAYNEX_DATA_KEYRING = Buffer.concat([
  Buffer.from([1]),
  Buffer.from([1]),
  KEY,
]).toString("base64");

let pool: Pool | null = null;
const created = {
  products: [] as string[],
  variants: [] as string[],
  orders: [] as string[],
  items: [] as string[],
  providerVariants: [] as string[],
};

before(async () => {
  if (!hasDb) return;
  const url = resolveTestDatabaseUrl();
  assert.ok(url);
  ensureSchemaOnce(url);
  pool = await openHarnessPool(url);
});

after(async () => {
  if (!pool) return;
  await pool.query(`DELETE FROM deliveries WHERE order_item_id = ANY($1::uuid[])`, [created.items]);
  await pool.query(`DELETE FROM stock_units WHERE order_item_id = ANY($1::uuid[])`, [created.items]);
  await pool.query(`DELETE FROM jobs WHERE queue = 'fulfillment' AND payload->>'orderId' = ANY($1::text[])`, [
    created.orders,
  ]);
  await pool.query(`DELETE FROM order_items WHERE id = ANY($1::uuid[])`, [created.items]);
  await pool.query(`DELETE FROM orders WHERE id = ANY($1::uuid[])`, [created.orders]);
  await pool.query(`DELETE FROM product_variants WHERE id = ANY($1::uuid[])`, [created.variants]);
  await pool.query(`DELETE FROM provider_variants WHERE id = ANY($1::uuid[])`, [
    created.providerVariants,
  ]);
  await pool.query(`DELETE FROM products WHERE id = ANY($1::uuid[])`, [created.products]);
  await pool.end();
});

type SeedKind = "own_stock" | "manual_chat" | "provider_code";

async function seedOrderItem(input: {
  kind: SeedKind;
  withStock?: boolean;
  stockReservedUntil?: Date;
  manualFulfillmentType?: "account_pool" | "code_pool";
}): Promise<{ orderId: string; itemId: string; variantId: string; unitId: string | null }> {
  assert.ok(pool);
  const productId = randomUUID();
  created.products.push(productId);
  await pool.query(
    `INSERT INTO products
       (id, title, slug, status, manual_fulfillment_type)
     VALUES ($1, $2, $3, 'active', $4)`,
    [productId, `Tick ${productId}`, `tick-${productId}`, input.manualFulfillmentType ?? null],
  );
  const variantId = randomUUID();
  created.variants.push(variantId);
  if (input.kind === "provider_code") {
    const providerVariantId = randomUUID();
    created.providerVariants.push(providerVariantId);
    await pool.query(
      `INSERT INTO provider_variants (id, provider, external_price_id, cost, is_active)
       VALUES ($1, $2, $3, 1, true)`,
      [providerVariantId, `tick_${providerVariantId.slice(0, 8)}`, `ext-${providerVariantId}`],
    );
    await pool.query(
      `INSERT INTO product_variants
         (id, product_id, name, fulfillment_type, provider_variant_id, price_mode,
          list_price, cost_amount, cost_currency, is_enabled)
       VALUES ($1, $2, 'v', 'provider_code', $3, 'commission', 10, 1, 'USD', true)`,
      [variantId, productId, providerVariantId],
    );
  } else {
    await pool.query(
      `INSERT INTO product_variants
         (id, product_id, name, fulfillment_type, price_mode, list_price, is_enabled)
       VALUES ($1, $2, 'v', $3, 'fixed', 10, true)`,
      [variantId, productId, input.kind],
    );
  }
  const orderId = randomUUID();
  created.orders.push(orderId);
  await pool.query(
    `INSERT INTO orders
       (id, guest_email, buyer_type, status, price_audience, fx_rate_to_bob,
        subtotal, total, paid_at)
     VALUES ($1, $2, 'guest', 'paid', 'client', 1, 10, 10, now())`,
    [orderId, `tick-${orderId}@test.local`],
  );
  const itemId = randomUUID();
  created.items.push(itemId);
  await pool.query(
    `INSERT INTO order_items
       (id, order_id, variant_id, product_title, variant_name, fulfillment_type,
        quantity, list_price, unit_price, line_total, fulfillment_status)
     VALUES ($1, $2, $3, 'Producto', 'Variante', $4, 1, 10, 10, 10, 'reserved')`,
    [itemId, orderId, variantId, input.kind],
  );
  let unitId: string | null = null;
  if (input.withStock && input.kind === "own_stock") {
    unitId = randomUUID();
    await pool.query(
      `INSERT INTO stock_units
         (id, variant_id, payload_enc, content_hash, status, order_item_id, reserved_until)
       VALUES ($1, $2, $3, $4, 'reserved', $5, $6)`,
      [
        unitId,
        variantId,
        sealContent({ code: "TICK-CODE" }),
        randomBytes(32),
        itemId,
        input.stockReservedUntil ?? new Date(Date.now() + 600_000),
      ],
    );
  }
  return { orderId, itemId, variantId, unitId };
}

/** Posterga releases de otras corridas para que el claim sea determinista. */
async function parkOtherReleaseJobs(keep: string[]): Promise<void> {
  assert.ok(pool);
  await pool.query(
    `UPDATE jobs SET run_at = now() + interval '1 day'
     WHERE queue = 'fulfillment' AND type = 'order.release' AND status = 'pending'
       AND NOT (payload->>'orderId' = ANY($1::text[]))`,
    [keep],
  );
}

async function enqueueRelease(orderId: string, runAt?: Date): Promise<string> {
  assert.ok(pool);
  const row = await pool.query<{ id: string }>(
    `INSERT INTO jobs (queue, type, payload, dedup_key, run_at)
     VALUES ('fulfillment', 'order.release', $1::jsonb, $2, $3)
     RETURNING id`,
    [
      JSON.stringify({ orderId, via: "tick-test" }),
      `order.release:${orderId}`,
      (runAt ?? new Date()).toISOString(),
    ],
  );
  return row.rows[0].id;
}

test("AC-OPS40a: camino feliz own_stock ⇒ delivered con stock e intents coherentes", { skip: !hasDb }, async () => {
  assert.ok(pool);
  const seed = await seedOrderItem({ kind: "own_stock", withStock: true });
  const jobId = await enqueueRelease(seed.orderId);
  await parkOtherReleaseJobs([seed.orderId]);

  const result = await runFulfillmentTick({ db: pool, workerId: "tick-happy" });

  assert.equal(result.locked, true);
  assert.equal(result.claimed, 1);
  assert.equal(result.delivered, 1);
  assert.equal(result.providerIntents, 0);
  assert.deepEqual(result.providersWithNewIntents, []);

  const unit = await pool.query<{ status: string }>(
    `SELECT status FROM stock_units WHERE id = $1`,
    [seed.unitId],
  );
  assert.equal(unit.rows[0].status, "delivered");
  const item = await pool.query<{ fulfillment_status: string }>(
    `SELECT fulfillment_status FROM order_items WHERE id = $1`,
    [seed.itemId],
  );
  assert.equal(item.rows[0].fulfillment_status, "delivered");
  const order = await pool.query<{ status: string }>(`SELECT status FROM orders WHERE id = $1`, [
    seed.orderId,
  ]);
  assert.equal(order.rows[0].status, "completed");
  const job = await pool.query<{ status: string }>(`SELECT status FROM jobs WHERE id = $1`, [jobId]);
  assert.equal(job.rows[0].status, "done");
});

test("pool manual: release espera selección admin y conserva la unidad reservada", { skip: !hasDb }, async () => {
  assert.ok(pool);
  const seed = await seedOrderItem({
    kind: "own_stock",
    withStock: true,
    manualFulfillmentType: "code_pool",
  });
  const jobId = await enqueueRelease(seed.orderId);
  await parkOtherReleaseJobs([seed.orderId]);

  const result = await runFulfillmentTick({ db: pool, workerId: "tick-manual-pool" });

  assert.equal(result.delivered, 0);
  assert.equal(result.awaitingManual, 1);
  const item = await pool.query<{ fulfillment_status: string }>(
    `SELECT fulfillment_status FROM order_items WHERE id = $1`,
    [seed.itemId],
  );
  assert.equal(item.rows[0].fulfillment_status, "awaiting_manual");
  const unit = await pool.query<{ status: string }>(
    `SELECT status FROM stock_units WHERE id = $1`,
    [seed.unitId],
  );
  assert.equal(unit.rows[0].status, "reserved");
  const deliveries = await pool.query<{ count: string }>(
    `SELECT count(*)::text AS count FROM deliveries WHERE order_item_id = $1`,
    [seed.itemId],
  );
  assert.equal(deliveries.rows[0].count, "0");
  const job = await pool.query<{ status: string }>(`SELECT status FROM jobs WHERE id = $1`, [jobId]);
  assert.equal(job.rows[0].status, "done");
});

test("AC-OPS40b: lock tomado ⇒ locked=false y cero efectos", { skip: !hasDb }, async () => {
  assert.ok(pool);
  const seed = await seedOrderItem({ kind: "own_stock", withStock: true });
  const jobId = await enqueueRelease(seed.orderId);

  const holder = await pool.connect();
  try {
    await holder.query(`SELECT pg_advisory_lock(4245001)`);
    const result = await runFulfillmentTick({ db: pool, workerId: "tick-locked" });
    assert.equal(result.locked, false);
    assert.equal(result.claimed, 0);
  } finally {
    await holder.query(`SELECT pg_advisory_unlock(4245001)`);
    holder.release();
  }

  const job = await pool.query<{ status: string; attempts: number }>(
    `SELECT status, attempts FROM jobs WHERE id = $1`,
    [jobId],
  );
  assert.equal(job.rows[0].status, "pending");
  assert.equal(job.rows[0].attempts, 0);
  const unit = await pool.query<{ status: string }>(
    `SELECT status FROM stock_units WHERE id = $1`,
    [seed.unitId],
  );
  assert.equal(unit.rows[0].status, "reserved");
});

test("AC-OPS40c: presupuesto agotado ⇒ timedOut y el resto queda para la próxima", { skip: !hasDb }, async () => {
  assert.ok(pool);
  const a = await seedOrderItem({ kind: "own_stock", withStock: true });
  const b = await seedOrderItem({ kind: "own_stock", withStock: true });
  const jobA = await enqueueRelease(a.orderId);
  const jobB = await enqueueRelease(b.orderId);
  await parkOtherReleaseJobs([a.orderId, b.orderId]);

  const realNow = Date.now();
  let ticks = 0;
  // El reloj salta 30 s en cada lectura posterior al arranque: el primer
  // chequeo de presupuesto del lote ya lo considera vencido (25 s).
  Date.now = () => realNow + 30_000 * ++ticks;
  try {
    const result = await runFulfillmentTick({ db: pool, workerId: "tick-budget" });
    assert.equal(result.locked, true);
    assert.equal(result.claimed, 2);
    assert.equal(result.timedOut, true);
    assert.equal(result.delivered, 0);
    assert.equal(result.retried, 2);
  } finally {
    Date.now = () => realNow;
  }

  const jobs = await pool.query<{ id: string; status: string; last_error: string | null }>(
    `SELECT id, status, last_error FROM jobs WHERE id = ANY($1::bigint[])`,
    [[jobA, jobB]],
  );
  assert.equal(jobs.rows.length, 2);
  for (const row of jobs.rows) {
    assert.equal(row.status, "pending");
    assert.match(String(row.last_error), /budget|presupuesto/i);
  }
  const units = await pool.query<{ status: string }>(
    `SELECT status FROM stock_units WHERE order_item_id = ANY($1::uuid[])`,
    [[a.itemId, b.itemId]],
  );
  assert.deepEqual(units.rows.map((row) => row.status), ["reserved", "reserved"]);
});

test("AC-OPS40d: recoverStuck devuelve a pending un processing con locked_at > 5 min", { skip: !hasDb }, async () => {
  assert.ok(pool);
  const seed = await seedOrderItem({ kind: "own_stock", withStock: true });
  // `run_at` futuro: recuperado a pending pero NO reclamado en esta corrida.
  const jobId = await enqueueRelease(seed.orderId, new Date(Date.now() + 3_600_000));
  await pool.query(
    `UPDATE jobs SET status = 'processing', locked_at = now() - interval '10 minutes',
            locked_by = 'worker-muerto' WHERE id = $1`,
    [jobId],
  );

  const result = await runFulfillmentTick({ db: pool, workerId: "tick-recover" });

  assert.equal(result.locked, true);
  assert.equal(result.recovered, 1);
  assert.equal(result.claimed, 0);
  const job = await pool.query<{ status: string; locked_at: Date | null }>(
    `SELECT status, locked_at FROM jobs WHERE id = $1`,
    [jobId],
  );
  assert.equal(job.rows[0].status, "pending");
  assert.equal(job.rows[0].locked_at, null);
});

test("AC-OPS40e: failed y awaitingManual se clasifican sin tocar el dominio", { skip: !hasDb }, async () => {
  assert.ok(pool);
  const manual = await seedOrderItem({ kind: "manual_chat" });
  const failing = await seedOrderItem({ kind: "provider_code" });
  await enqueueRelease(manual.orderId);
  await enqueueRelease(failing.orderId);
  await parkOtherReleaseJobs([manual.orderId, failing.orderId]);

  const result = await runFulfillmentTick({
    db: pool,
    workerId: "tick-classify",
    providerPort: unavailableProviderPort,
  });

  assert.equal(result.claimed, 2);
  assert.equal(result.awaitingManual, 1);
  assert.equal(result.failed, 1);
  assert.equal(result.delivered, 0);

  const manualItem = await pool.query<{ fulfillment_status: string }>(
    `SELECT fulfillment_status FROM order_items WHERE id = $1`,
    [manual.itemId],
  );
  assert.equal(manualItem.rows[0].fulfillment_status, "awaiting_manual");
  const failedItem = await pool.query<{ fulfillment_status: string; failure_reason: string | null }>(
    `SELECT fulfillment_status, failure_reason FROM order_items WHERE id = $1`,
    [failing.itemId],
  );
  assert.equal(failedItem.rows[0].fulfillment_status, "failed");
  assert.ok(failedItem.rows[0].failure_reason);
});

test("AC-OPS40: el lote del tick es el del registro (5)", () => {
  assert.equal(FULFILLMENT_TICK_LIMIT, 5);
});

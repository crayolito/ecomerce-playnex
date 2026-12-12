/**
 * U23 — respaldo reclamable del intent (AC-OPS44). El intent nace con
 * `next_retry_at = now()`: si el kick inmediato no corre (o falla), el tick
 * periódico lo ve. No se reimplementa el kick ni se toca `infra/**`.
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
import { insertProviderIntent } from "../../src/features/entrega/data/provider-orders.ts";
import { claimDueForRetry } from "../../src/features/vemper/data/provider-orders.ts";
import { runProviderTick } from "../../src/features/vemper/infra/tick.ts";

const hasDb = isHappyPathAvailable();
const PROVIDER = "ops_kick";

let pool: Pool | null = null;
let orderId: string | null = null;
let userId: string | null = null;
let productId: string | null = null;
let variantId: string | null = null;
let providerVariantId: string | null = null;
let itemId: string | null = null;

before(async () => {
  if (!hasDb) return;
  const url = resolveTestDatabaseUrl();
  assert.ok(url);
  ensureSchemaOnce(url);
  pool = await openHarnessPool(url);

  productId = randomUUID();
  await pool.query(
    `INSERT INTO products (id, title, slug, status) VALUES ($1, $2, $3, 'active')`,
    [productId, `K ${productId}`, `k-${productId}`],
  );
  providerVariantId = randomUUID();
  await pool.query(
    `INSERT INTO provider_variants (id, provider, external_price_id, cost, is_active)
     VALUES ($1, $2, $3, 1, true)`,
    [providerVariantId, PROVIDER, `ext-${providerVariantId}`],
  );
  variantId = randomUUID();
  await pool.query(
    `INSERT INTO product_variants
       (id, product_id, name, fulfillment_type, provider_variant_id, price_mode,
        list_price, cost_amount, cost_currency, is_enabled)
     VALUES ($1, $2, 'v', 'provider_code', $3, 'commission', 10, 1, 'USD', true)`,
    [variantId, productId, providerVariantId],
  );
  userId = randomUUID();
  await pool.query(
    `INSERT INTO users (id, email, password_hash) VALUES ($1, $2, 'x')`,
    [userId, `kick-${userId}@test.local`],
  );
  orderId = randomUUID();
  await pool.query(
    `INSERT INTO orders
       (id, user_id, buyer_type, status, price_audience, fx_rate_to_bob, subtotal, total, paid_at)
     VALUES ($1, $2, 'customer', 'paid', 'client', 1, 10, 10, now())`,
    [orderId, userId],
  );
  itemId = randomUUID();
  await pool.query(
    `INSERT INTO order_items
       (id, order_id, variant_id, product_title, variant_name, fulfillment_type,
        quantity, list_price, unit_price, line_total, fulfillment_status)
     VALUES ($1, $2, $3, 'Producto', 'Variante', 'provider_code', 1, 10, 10, 10, 'pending')`,
    [itemId, orderId, variantId],
  );
});

after(async () => {
  if (pool) {
    if (itemId) {
      await pool.query(`DELETE FROM provider_orders WHERE order_item_id = $1`, [itemId]);
      await pool.query(`DELETE FROM order_items WHERE id = $1`, [itemId]);
    }
    if (orderId) await pool.query(`DELETE FROM orders WHERE id = $1`, [orderId]);
    if (userId) await pool.query(`DELETE FROM users WHERE id = $1`, [userId]);
    if (variantId) await pool.query(`DELETE FROM product_variants WHERE id = $1`, [variantId]);
    if (providerVariantId) {
      await pool.query(`DELETE FROM provider_variants WHERE id = $1`, [providerVariantId]);
    }
    if (productId) await pool.query(`DELETE FROM products WHERE id = $1`, [productId]);
    await pool.end();
  }
});

test("AC-OPS44: el intent nace con next_retry_at y el tick lo reclama sin kick", { skip: !hasDb }, async () => {
  assert.ok(pool && itemId && variantId);
  const created = await insertProviderIntent(pool, {
    orderItemId: itemId,
    variantId,
    idempotencyKey: `${itemId}-1`,
  });
  assert.equal(created, true);

  const row = await pool.query<{ id: string; next_retry_at: Date | null; status: string }>(
    `SELECT id, next_retry_at, status FROM provider_orders WHERE order_item_id = $1`,
    [itemId],
  );
  assert.equal(row.rows[0].status, "pending");
  assert.notEqual(row.rows[0].next_retry_at, null);

  const claimed = await claimDueForRetry(pool, PROVIDER, { limit: 10, now: new Date() });
  assert.deepEqual(claimed, [row.rows[0].id]);
});

test("AC-OPS44: insertProviderIntent es idempotente (segundo intent no duplica)", { skip: !hasDb }, async () => {
  assert.ok(pool && itemId && variantId);
  const again = await insertProviderIntent(pool, {
    orderItemId: itemId,
    variantId,
    idempotencyKey: `${itemId}-1`,
  });
  assert.equal(again, false);
  const rows = await pool.query<{ n: number }>(
    `SELECT count(*)::int AS n FROM provider_orders WHERE order_item_id = $1`,
    [itemId],
  );
  assert.equal(rows.rows[0].n, 1);
});

test("AC-OPS44: kick con el lock tomado ⇒ skip, sin tocar el intent", { skip: !hasDb }, async () => {
  assert.ok(pool && itemId);
  const holder = await pool.connect();
  try {
    await holder.query("SELECT pg_advisory_lock(hashtext($1))", [`${PROVIDER}:tick`]);
    const out = await runProviderTick({ db: pool, provider: PROVIDER, correlationId: "ops-kick" });
    assert.equal(out.locked, false);
    const row = await pool.query<{ status: string }>(
      `SELECT status FROM provider_orders WHERE order_item_id = $1`,
      [itemId],
    );
    // `processing` es del claim del test anterior: el skip no la empeora.
    assert.ok(["pending", "processing"].includes(row.rows[0].status));
  } finally {
    await holder.query("SELECT pg_advisory_unlock(hashtext($1))", [`${PROVIDER}:tick`]);
    holder.release();
  }
});

test("AC-OPS44: kick sin cuenta ⇒ release intacta y el intent sigue reclamable", { skip: !hasDb }, async () => {
  assert.ok(pool && itemId);
  const out = await runProviderTick({ db: pool, provider: PROVIDER, correlationId: "ops-kick" });
  assert.equal(out.locked, true);
  assert.equal(out.retry, null);
  const row = await pool.query<{ status: string; next_retry_at: Date | null }>(
    `SELECT status, next_retry_at FROM provider_orders WHERE order_item_id = $1`,
    [itemId],
  );
  assert.notEqual(row.rows[0].status, "completed");
  assert.notEqual(row.rows[0].next_retry_at, null);
});

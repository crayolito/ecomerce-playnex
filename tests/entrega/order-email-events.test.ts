/**
 * U-16 / AC-EM-16/17: el encolado del correo ocurre DENTRO de la TX del release
 * y de la entrega de proveedor. Nivel 3 contra `playnex_test`.
 *
 * Cubre: rollback sin job, dedup en un segundo release, concurrencia real entre
 * dos conexiones, automático `failed` que no dispara y el camino del proveedor.
 */
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { after, test } from "node:test";
import type { Pool, PoolClient } from "pg";
import {
  ensureSchemaOnce,
  isHappyPathAvailable,
  openHarnessPool,
  resolveTestDatabaseUrl,
  withTestTransaction,
} from "../../scripts/pg-test-harness.mjs";
import { consumeRelease } from "../../src/features/entrega/application/consume-release.ts";
import { completeProviderDelivery } from "../../src/features/entrega/application/complete-provider-delivery.ts";
import { sealContent } from "../../src/features/entrega/infra/keyring.ts";
import type { Queryable } from "../../src/features/entrega/data/db.ts";

const KEY = randomBytes(32);
process.env.PLAYNEX_DATA_KEYRING = Buffer.concat([
  Buffer.from([1]),
  Buffer.from([1]),
  KEY,
]).toString("base64");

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

type FulfillmentType = "own_stock" | "manual_chat" | "provider_code";

async function seedVariant(c: PoolClient, type: FulfillmentType): Promise<string> {
  const productId = randomUUID();
  await c.query(
    `INSERT INTO products (id, title, slug, status) VALUES ($1, $2, $3, 'active')`,
    [productId, `P ${productId}`, `p-${productId}`],
  );
  const variantId = randomUUID();
  if (type === "provider_code") {
    const providerVariantId = randomUUID();
    await c.query(
      `INSERT INTO provider_variants (id, provider, external_price_id, cost, is_active)
       VALUES ($1, 'centralone', $2, 1, true)`,
      [providerVariantId, `ext-${providerVariantId}`],
    );
    await c.query(
      `INSERT INTO product_variants
         (id, product_id, name, fulfillment_type, provider_variant_id, price_mode,
          list_price, cost_amount, cost_currency, is_enabled)
       VALUES ($1, $2, 'v', 'provider_code', $3, 'commission', 10, 1, 'USD', true)`,
      [variantId, productId, providerVariantId],
    );
    return variantId;
  }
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
  input: { orderId: string; type: FulfillmentType; status: string; quantity?: number },
): Promise<string> {
  const variantId = await seedVariant(c, input.type);
  const id = randomUUID();
  const qty = input.quantity ?? 1;
  await c.query(
    `INSERT INTO order_items
       (id, order_id, variant_id, product_title, variant_name, fulfillment_type,
        quantity, list_price, unit_price, line_total, fulfillment_status)
     VALUES ($1, $2, $3, 'Producto', 'Variante', $4, $5, 10, 10, $5::int * 10, $6)`,
    [id, input.orderId, variantId, input.type, qty, input.status],
  );
  return id;
}

async function seedUnit(c: PoolClient, variantId: string, orderItemId: string): Promise<void> {
  await c.query(
    `INSERT INTO stock_units
       (id, variant_id, payload_enc, content_hash, status, order_item_id, reserved_until)
     VALUES ($1, $2, $3, $4, 'reserved', $5, $6)`,
    [
      randomUUID(),
      variantId,
      sealContent({ v: 1, kind: "manual", fields: [{ label: "Cuenta", value: "a@b.c" }] }),
      randomBytes(32),
      orderItemId,
      new Date(Date.now() + 600_000),
    ],
  );
}

async function jobsByOrder(c: Queryable, orderId: string): Promise<string[]> {
  const result = await c.query<{ type: string; dedup_key: string }>(
    `SELECT type, dedup_key FROM jobs WHERE dedup_key LIKE $1 ORDER BY id`,
    [`email:%:${orderId}`],
  );
  return result.rows.map((row) => row.dedup_key ?? row.type);
}

test("release manual: job en la misma TX, segundo release no duplica", { skip: !hasDb }, async () => {
  const p = await pool();
  await withTestTransaction(p, async (c) => {
    const orderId = await seedOrder(c);
    await seedItem(c, { orderId, type: "manual_chat", status: "pending" });

    await consumeRelease(c, { payload: { orderId, via: "test" } });
    assert.deepEqual(await jobsByOrder(c, orderId), [
      `email:pedido.manual_pendiente:${orderId}`,
    ]);

    await consumeRelease(c, { payload: { orderId, via: "test" } });
    assert.deepEqual(await jobsByOrder(c, orderId), [
      `email:pedido.manual_pendiente:${orderId}`,
    ]);
  });
});

test("release own_stock: job automático listo y ninguno manual", { skip: !hasDb }, async () => {
  const p = await pool();
  await withTestTransaction(p, async (c) => {
    const orderId = await seedOrder(c);
    const itemId = await seedItem(c, { orderId, type: "own_stock", status: "pending" });
    const variant = await c.query<{ variant_id: string }>(
      `SELECT variant_id FROM order_items WHERE id = $1`,
      [itemId],
    );
    await seedUnit(c, variant.rows[0]!.variant_id, itemId);

    const outcome = await consumeRelease(c, { payload: { orderId, via: "test" } });
    assert.equal(outcome.delivered, 1);
    assert.deepEqual(await jobsByOrder(c, orderId), [
      `email:pedido.automatico_listo:${orderId}`,
    ]);
  });
});

test("release con un automático failed no dispara el correo automático", { skip: !hasDb }, async () => {
  const p = await pool();
  await withTestTransaction(p, async (c) => {
    const orderId = await seedOrder(c);
    await seedItem(c, { orderId, type: "own_stock", status: "pending" });

    const outcome = await consumeRelease(c, { payload: { orderId, via: "test" } });
    assert.equal(outcome.failed, 1);
    assert.deepEqual(await jobsByOrder(c, orderId), []);
  });
});

test("rollback de la TX: no queda job de correo", { skip: !hasDb }, async () => {
  const p = await pool();
  const c = await p.connect();
  let orderId = "";
  try {
    await c.query("BEGIN");
    orderId = await seedOrder(c);
    await seedItem(c, { orderId, type: "manual_chat", status: "pending" });
    await consumeRelease(c, { payload: { orderId, via: "test" } });
    assert.deepEqual(await jobsByOrder(c, orderId), [
      `email:pedido.manual_pendiente:${orderId}`,
    ]);
    await c.query("ROLLBACK");
  } finally {
    c.release();
  }
  assert.deepEqual(await jobsByOrder(p, orderId), []);
});

test("completeProviderDelivery: automático listo una sola vez", { skip: !hasDb }, async () => {
  const p = await pool();
  await withTestTransaction(p, async (c) => {
    const orderId = await seedOrder(c);
    const itemId = await seedItem(c, { orderId, type: "provider_code", status: "processing" });
    const providerOrderId = randomUUID();
    await c.query(
      `INSERT INTO provider_orders
         (id, order_item_id, provider, attempt_no, idempotency_key, status)
       VALUES ($1, $2, 'centralone', 1, $3, 'processing')`,
      [providerOrderId, itemId, `${itemId}-1`],
    );

    const first = await completeProviderDelivery(c, {
      providerOrderId,
      content: { v: 1, kind: "manual", fields: [{ label: "Código", value: "XYZ" }] },
      externalOrderId: "SV-1",
      costTotalUsd: "1",
    });
    assert.equal(first.kind, "delivered");
    assert.deepEqual(await jobsByOrder(c, orderId), [
      `email:pedido.automatico_listo:${orderId}`,
    ]);

    const second = await completeProviderDelivery(c, {
      providerOrderId,
      content: { v: 1, kind: "manual", fields: [{ label: "Código", value: "XYZ" }] },
      externalOrderId: "SV-1",
      costTotalUsd: "1",
    });
    assert.equal(second.kind, "noop");
    assert.deepEqual(await jobsByOrder(c, orderId), [
      `email:pedido.automatico_listo:${orderId}`,
    ]);
  });
});

test("dos releases concurrentes del mismo pedido encolan UN job", { skip: !hasDb }, async () => {
  const p = await pool();
  const setup = await p.connect();
  let orderId = "";
  try {
    orderId = await seedOrder(setup);
    await seedItem(setup, { orderId, type: "manual_chat", status: "pending" });
  } finally {
    setup.release();
  }

  const a = await p.connect();
  const b = await p.connect();
  try {
    await Promise.all([
      (async () => {
        await a.query("BEGIN");
        await consumeRelease(a, { payload: { orderId, via: "test" } });
        await a.query("COMMIT");
      })(),
      (async () => {
        await b.query("BEGIN");
        await consumeRelease(b, { payload: { orderId, via: "test" } });
        await b.query("COMMIT");
      })(),
    ]);
  } finally {
    a.release();
    b.release();
  }

  try {
    const count = await p.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM jobs WHERE dedup_key = $1`,
      [`email:pedido.manual_pendiente:${orderId}`],
    );
    assert.equal(count.rows[0]!.n, 1);
  } finally {
    await p.query(`DELETE FROM jobs WHERE dedup_key LIKE $1`, [`email:%:${orderId}`]);
    await p.query(
      `DELETE FROM stock_units WHERE order_item_id IN (SELECT id FROM order_items WHERE order_id = $1)`,
      [orderId],
    );
    await p.query(`DELETE FROM order_items WHERE order_id = $1`, [orderId]);
    await p.query(`DELETE FROM orders WHERE id = $1`, [orderId]);
  }
});

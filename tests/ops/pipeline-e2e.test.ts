/**
 * U18 — E2E del pipeline real sobre BD de test (AC-OPS30).
 *
 * `order.paid` → `fraud-tick` → `order.release` → `fulfillment-tick` →
 * `delivery`, con **dos corridas de fulfillment en paralelo** en el medio:
 * un solo release, una sola entrega y el pedido completado una sola vez.
 * Sin red: el ítem es `own_stock`, la entrega sale de `stock_units`.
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
import { sealContent } from "../../src/features/entrega/infra/keyring.ts";
import { runFraudTick } from "../../src/features/antifraud/application/fraud-tick.ts";
import { runFulfillmentTick } from "../../src/features/entrega/infra/tick.ts";

const hasDb = isHappyPathAvailable();

const KEY = randomBytes(32);
process.env.PLAYNEX_DATA_KEYRING = Buffer.concat([
  Buffer.from([1]),
  Buffer.from([1]),
  KEY,
]).toString("base64");

let pool: Pool | null = null;
let previousSettings: Record<string, unknown> | null = null;
const ids = {
  productId: "",
  variantId: "",
  orderId: "",
  itemId: "",
  unitId: "",
};

before(async () => {
  if (!hasDb) return;
  const url = resolveTestDatabaseUrl();
  assert.ok(url);
  ensureSchemaOnce(url);
  pool = await openHarnessPool(url);
  const current = await pool.query(`SELECT * FROM fraud_settings WHERE id = true`);
  previousSettings = current.rows[0] ?? null;
  await pool.query(
    `UPDATE fraud_settings
     SET enabled = true, high_value_threshold_bob = 500, manual_review_threshold_bob = 2000,
         high_value_threshold_usd = 72, manual_review_threshold_usd = 300
     WHERE id = true`,
  );
});

after(async () => {
  if (!pool) return;
  // La restauración de settings va PRIMERO y aparte: si un DELETE falla, el
  // estado global de antifraude no puede quedar prendido para otras suites.
  if (previousSettings) {
    await pool.query(
      `UPDATE fraud_settings SET enabled = $1, high_value_threshold_bob = $2,
              manual_review_threshold_bob = $3, high_value_threshold_usd = $4,
              manual_review_threshold_usd = $5 WHERE id = true`,
      [
        previousSettings.enabled,
        previousSettings.high_value_threshold_bob,
        previousSettings.manual_review_threshold_bob,
        previousSettings.high_value_threshold_usd,
        previousSettings.manual_review_threshold_usd,
      ],
    );
  }
  await pool.query(`DELETE FROM jobs WHERE dedup_key LIKE $1`, [
    `%:${ids.orderId}%`,
  ]);
  if (ids.itemId) {
    await pool.query(`DELETE FROM deliveries WHERE order_item_id = $1`, [ids.itemId]);
    await pool.query(`DELETE FROM stock_units WHERE order_item_id = $1`, [ids.itemId]);
    await pool.query(`DELETE FROM order_items WHERE id = $1`, [ids.itemId]);
  }
  // `fraud_decisions` es append-only (trigger): el pedido del fixture queda
  // como historial del test DB. Sí se limpia todo lo operativo del ítem.
  if (ids.orderId) {
    await pool.query(`UPDATE orders SET status = 'cancelled' WHERE id = $1`, [ids.orderId]);
  }
  if (ids.variantId) {
    await pool.query(`DELETE FROM product_variants WHERE id = $1`, [ids.variantId]);
  }
  if (ids.productId) await pool.query(`DELETE FROM products WHERE id = $1`, [ids.productId]);
  await pool.end();
});

async function seedPipeline(): Promise<void> {
  assert.ok(pool);
  ids.productId = randomUUID();
  await pool.query(
    `INSERT INTO products (id, title, slug, status) VALUES ($1, $2, $3, 'active')`,
    [ids.productId, `E2E ${ids.productId}`, `e2e-${ids.productId}`],
  );
  ids.variantId = randomUUID();
  await pool.query(
    `INSERT INTO product_variants
       (id, product_id, name, fulfillment_type, price_mode, list_price, is_enabled)
     VALUES ($1, $2, 'v', 'own_stock', 'fixed', 10, true)`,
    [ids.variantId, ids.productId],
  );
  ids.orderId = randomUUID();
  await pool.query(
    `INSERT INTO orders
       (id, guest_email, buyer_type, status, price_audience, fx_rate_to_bob,
        subtotal, total, paid_at)
     VALUES ($1, $2, 'guest', 'paid', 'client', 1, 10, 10, now())`,
    [ids.orderId, `e2e-${ids.orderId}@test.local`],
  );
  ids.itemId = randomUUID();
  await pool.query(
    `INSERT INTO order_items
       (id, order_id, variant_id, product_title, variant_name, fulfillment_type,
        quantity, list_price, unit_price, line_total, fulfillment_status)
     VALUES ($1, $2, $3, 'Producto', 'Variante', 'own_stock', 1, 10, 10, 10, 'reserved')`,
    [ids.itemId, ids.orderId, ids.variantId],
  );
  ids.unitId = randomUUID();
  await pool.query(
    `INSERT INTO stock_units
       (id, variant_id, payload_enc, content_hash, status, order_item_id, reserved_until)
     VALUES ($1, $2, $3, $4, 'reserved', $5, now() + interval '10 minutes')`,
    [
      ids.unitId,
      ids.variantId,
      sealContent({ code: "E2E-CODE" }),
      randomBytes(32),
      ids.itemId,
    ],
  );
  await pool.query(
    `INSERT INTO jobs (queue, type, payload, dedup_key)
     VALUES ('post_payment', 'order.paid', $1::jsonb, $2)`,
    [JSON.stringify({ orderId: ids.orderId, paymentId: null }), `order.paid:${ids.orderId}`],
  );
}

test("AC-OPS30: order.paid→release→delivery con corrida solapada ⇒ un release y una entrega", { skip: !hasDb }, async () => {
  assert.ok(pool);
  await seedPipeline();

  const fraud = await runFraudTick({ db: pool, workerId: "e2e-fraud", purgeDays: null });
  assert.equal(fraud.locked, true);
  assert.ok(fraud.claimed >= 1);
  const releaseJob = await pool.query<{ id: string; status: string }>(
    `SELECT id, status FROM jobs WHERE dedup_key = $1`,
    [`order.release:${ids.orderId}`],
  );
  assert.equal(releaseJob.rows.length, 1, "un release por pedido");
  assert.equal(releaseJob.rows[0].status, "pending");

  const [a, b] = await Promise.all([
    runFulfillmentTick({ db: pool, workerId: "e2e-ful-a" }),
    runFulfillmentTick({ db: pool, workerId: "e2e-ful-b" }),
  ]);
  assert.equal([a, b].filter((run) => run.locked).length, 1, "una corrida toma el lock");

  const releaseAfter = await pool.query<{ status: string }>(
    `SELECT status FROM jobs WHERE id = $1`,
    [releaseJob.rows[0].id],
  );
  assert.equal(releaseAfter.rows[0].status, "done");

  const deliveries = await pool.query(`SELECT 1 FROM deliveries WHERE order_item_id = $1`, [
    ids.itemId,
  ]);
  assert.equal(deliveries.rows.length, 1, "una sola entrega");

  const units = await pool.query<{ status: string }>(
    `SELECT status FROM stock_units WHERE order_item_id = $1`,
    [ids.itemId],
  );
  assert.deepEqual(units.rows.map((row) => row.status), ["delivered"]);

  const item = await pool.query<{ fulfillment_status: string }>(
    `SELECT fulfillment_status FROM order_items WHERE id = $1`,
    [ids.itemId],
  );
  assert.equal(item.rows[0].fulfillment_status, "delivered");

  const order = await pool.query<{ status: string; completed_at: Date | null }>(
    `SELECT status, completed_at FROM orders WHERE id = $1`,
    [ids.orderId],
  );
  assert.equal(order.rows[0].status, "completed");
  assert.ok(order.rows[0].completed_at);

  const releases = await pool.query(
    `SELECT count(*)::int AS n FROM jobs WHERE queue = 'fulfillment' AND type = 'order.release'
     AND dedup_key = $1`,
    [`order.release:${ids.orderId}`],
  );
  assert.equal(releases.rows[0].n, 1);

  // Segunda corrida secuencial: no duplica nada (idempotencia del release).
  await runFulfillmentTick({ db: pool, workerId: "e2e-ful-c" });
  const deliveries2 = await pool.query(`SELECT 1 FROM deliveries WHERE order_item_id = $1`, [
    ids.itemId,
  ]);
  assert.equal(deliveries2.rows.length, 1);
});

/**
 * U3 — contrato de render del contenido de Entrega (AC-INV-15, RECONCILIAR-2).
 *
 * Admin importa unidades `{v:1, fields:[…]}`; la vista del cliente debe
 * presentarlas como filas `{label,value}` — sin `v`, sin JSON crudo y sin el
 * blob cifrado. Un nivel unitario del envelope y otro real contra `deliveries`.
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
import { getOrderDeliveryView } from "../../src/features/entrega/application/get-order-delivery-view.ts";
import {
  flattenForView,
  MANUAL_MAX_FIELDS,
  VIEW_MAX_LABEL,
  VIEW_MAX_VALUE,
} from "../../src/features/entrega/domain/content-envelope.ts";
import { sealContent } from "../../src/features/entrega/infra/keyring.ts";

process.env.PLAYNEX_DATA_KEYRING = Buffer.concat([
  Buffer.from([1]),
  Buffer.from([1]),
  randomBytes(32),
]).toString("base64");

const available = isHappyPathAvailable();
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

const UNIT = { v: 1, fields: [{ label: "Usuario", value: "ana" }, { label: "Clave", value: "s3cr3t" }] };

test("AC-INV-15: unidad importada {v:1,fields} se ve como filas label/value", () => {
  const rows = flattenForView({ v: 1, kind: "stock", units: [UNIT] });
  assert.deepEqual(rows, [
    { label: "Usuario", value: "ana" },
    { label: "Clave", value: "s3cr3t" },
  ]);

  // Cada fila es texto plano: nada de objetos serializados ni la versión del envelope.
  assert.ok(rows.every((row) => typeof row.value === "string"));
  assert.ok(rows.every((row) => !/\{\s*"v"\s*:/.test(row.value)));
  assert.ok(rows.every((row) => !/^\s*[{\[]/.test(row.value)));

  // Envelope que arma Admin directo (sin `kind`): mismo contrato.
  assert.deepEqual(flattenForView({ v: 1, fields: UNIT.fields }), rows);
});

test("AC-INV-15: límites de presentación sin mutar el blob", () => {
  const longLabel = "L".repeat(VIEW_MAX_LABEL + 5);
  const longValue = "V".repeat(VIEW_MAX_VALUE + 5);
  const manyFields = Array.from({ length: MANUAL_MAX_FIELDS + 3 }, (_, index) => ({
    label: `f${index}`,
    value: "x",
  }));
  const rows = flattenForView({ v: 1, fields: [{ label: longLabel, value: longValue }, ...manyFields] });
  assert.equal(rows.length, MANUAL_MAX_FIELDS);
  assert.equal(rows[0].label.length, VIEW_MAX_LABEL);
  assert.equal(rows[0].value.length, VIEW_MAX_VALUE);
});

test("AC-INV-15: la vista real entrega filas aplanadas y nunca el blob ni el envelope", { skip: !available }, async () => {
  const pool = await testPool();
  await withTestTransaction(pool, async (c: PoolClient) => {
    const order = await c.query<{ id: string }>(
      `INSERT INTO orders (guest_email, buyer_type, access_token_hash, status, currency, subtotal, discount_total, total, price_audience, fx_rate_to_bob)
       VALUES ($1, 'guest', $2, 'paid', 'BOB', 10, 0, 10, 'client', '6.960000') RETURNING id`,
      [`g-${randomUUID().slice(0, 8)}@test.local`, randomBytes(32)],
    );
    const orderId = order.rows[0].id;
    const productId = randomUUID();
    await c.query(`INSERT INTO products (id, title, slug, status) VALUES ($1, 'P', $2, 'active')`, [
      productId,
      `p-${productId}`,
    ]);
    const variantId = randomUUID();
    await c.query(
      `INSERT INTO product_variants (id, product_id, name, fulfillment_type, price_mode, list_price, is_enabled)
       VALUES ($1, $2, 'v', 'own_stock', 'fixed', 10, true)`,
      [variantId, productId],
    );
    const item = await c.query<{ id: string }>(
      `INSERT INTO order_items (
         order_id, variant_id, product_title, variant_name, fulfillment_type,
         quantity, list_price, unit_price, line_total, fulfillment_status
       ) VALUES ($1, $2, 'Gift Card', 'v', 'own_stock', 1, 10, 10, 10, 'delivered')
       RETURNING id`,
      [orderId, variantId],
    );
    await c.query(
      `INSERT INTO deliveries (order_item_id, source, status, content_enc, delivered_at)
       VALUES ($1, 'own_stock', 'delivered', $2, now())`,
      [item.rows[0].id, sealContent({ v: 1, kind: "stock", units: [UNIT] })],
    );

    const view = await getOrderDeliveryView({ orderId }, c);
    assert.equal(view.items[0].fulfillmentStatus, "delivered");
    assert.deepEqual(view.items[0].content, [
      { label: "Usuario", value: "ana" },
      { label: "Clave", value: "s3cr3t" },
    ]);

    const serialized = JSON.stringify(view);
    assert.equal(serialized.includes('"v":1'), false);
    assert.equal(serialized.includes("content_enc"), false);
    assert.equal(serialized.includes("failure_reason"), false);
  });
});

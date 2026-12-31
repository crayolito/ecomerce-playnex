/**
 * S5 — migración 0058: los avisos legacy `system` de entrega manual se
 * convierten a mensajes `delivery` admin con campos estructurados y se
 * deduplican contra un `delivery` ya existente.
 */
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";
import type { Pool, PoolClient } from "pg";
import {
  ensureSchemaOnce,
  isHappyPathAvailable,
  openHarnessPool,
  resolveTestDatabaseUrl,
  withTestTransaction,
} from "../../scripts/pg-test-harness.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const migrationPath = join(root, "db/migrations/0058_chat_delivery_backfill.sql");
const migrationSql = readFileSync(migrationPath, "utf8");
const upSql = migrationSql.slice(
  migrationSql.indexOf("-- migrate:up") + "-- migrate:up".length,
  migrationSql.indexOf("-- migrate:down"),
);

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

async function seedUser(c: PoolClient, role: "admin" | "customer"): Promise<string> {
  const id = randomUUID();
  await c.query(
    `INSERT INTO users (id, email, password_hash, role) VALUES ($1, $2, 'x', $3)`,
    [id, `migration-${id}@test.local`, role],
  );
  return id;
}

async function seedLegacyDelivery(
  c: PoolClient,
  input: {
    adminId: string;
    customerId: string;
    body: string;
    deliveredAt: string;
    withExistingDeliveryMessage?: boolean;
  },
): Promise<{ orderId: string; itemId: string; conversationId: string }> {
  const orderId = randomUUID();
  await c.query(
    `INSERT INTO orders
       (id, user_id, buyer_type, access_token_hash, status, price_audience,
        fx_rate_to_bob, subtotal, total, paid_at)
     VALUES ($1, $2, 'customer', $3, 'fulfilling', 'client', 1, 10, 10, now())`,
    [orderId, input.customerId, randomBytes(32)],
  );
  const productId = randomUUID();
  await c.query(
    `INSERT INTO products (id, title, slug, status, manual_fulfillment_type)
     VALUES ($1, 'Producto', $2, 'active', 'manual_topup')`,
    [productId, `p-${productId}`],
  );
  const variantId = randomUUID();
  await c.query(
    `INSERT INTO product_variants
       (id, product_id, name, fulfillment_type, price_mode, list_price, is_enabled)
     VALUES ($1, $2, 'v', 'manual_chat', 'fixed', 10, true)`,
    [variantId, productId],
  );
  const itemId = randomUUID();
  await c.query(
    `INSERT INTO order_items
       (id, order_id, variant_id, product_title, variant_name, fulfillment_type,
        quantity, list_price, unit_price, line_total, fulfillment_status)
     VALUES ($1, $2, $3, 'Producto', 'v', 'manual_chat', 1, 10, 10, 10, 'delivered')`,
    [itemId, orderId, variantId],
  );
  await c.query(
    `INSERT INTO deliveries
       (order_item_id, source, status, content_enc, delivered_by, delivered_at)
     VALUES ($1, 'admin_manual', 'delivered', $2, $3, $4::timestamptz)`,
    [itemId, Buffer.from("encrypted"), input.adminId, input.deliveredAt],
  );
  const conversation = await c.query<{ id: string }>(
    `INSERT INTO conversations (user_id, order_id, topic, status)
     VALUES ($1, $2, 'manual_request', 'open') RETURNING id`,
    [input.customerId, orderId],
  );
  const conversationId = conversation.rows[0]!.id;
  await c.query(
    `INSERT INTO messages
       (conversation_id, sender_type, sender_user_id, kind, body, created_at)
     VALUES ($1, 'system', NULL, 'text', $2, $3::timestamptz)`,
    [conversationId, input.body, input.deliveredAt],
  );
  if (input.withExistingDeliveryMessage) {
    await c.query(
      `INSERT INTO messages
         (conversation_id, sender_type, sender_user_id, kind, body,
          order_item_id, delivery_fields)
       VALUES ($1, 'admin', $2, 'delivery', $3, $4, $5::jsonb)`,
      [
        conversationId,
        input.adminId,
        "Comprobante de recarga: existente",
        itemId,
        JSON.stringify({
          kind: "fields",
          fields: [{ label: "Comprobante de recarga", value: "existente" }],
        }),
      ],
    );
  }
  return { orderId, itemId, conversationId };
}

test("S5 migración 0058: convierte system legacy a delivery admin con campos parseados", { skip: !hasDb }, async () => {
  await withTestTransaction(await pool(), async (c) => {
    const admin = await seedUser(c, "admin");
    const customer = await seedUser(c, "customer");
    const deliveredAt = "2026-01-02T03:04:05.000Z";
    const seeded = await seedLegacyDelivery(c, {
      adminId: admin,
      customerId: customer,
      deliveredAt,
      body:
        "Entrega manual entregada:\nComprobante de recarga: 520 Diamantes acreditados correctamente (Ref PX-001027)",
    });

    await c.query(upSql);

    const rows = await c.query<{
      sender_type: string;
      sender_user_id: string | null;
      kind: string;
      body: string;
      order_item_id: string | null;
      delivery_fields: unknown;
    }>(
      `SELECT sender_type, sender_user_id, kind, body, order_item_id, delivery_fields
       FROM messages WHERE conversation_id = $1`,
      [seeded.conversationId],
    );
    assert.equal(rows.rows.length, 1);
    assert.deepEqual(rows.rows[0], {
      sender_type: "admin",
      sender_user_id: admin,
      kind: "delivery",
      body:
        "Comprobante de recarga: 520 Diamantes acreditados correctamente (Ref PX-001027)",
      order_item_id: seeded.itemId,
      delivery_fields: {
        kind: "fields",
        fields: [
          {
            label: "Comprobante de recarga",
            value: "520 Diamantes acreditados correctamente (Ref PX-001027)",
          },
        ],
      },
    });
  });
});

test("S5 migración 0058: si el ítem ya tiene delivery, conserva ese mensaje y borra el system duplicado", { skip: !hasDb }, async () => {
  await withTestTransaction(await pool(), async (c) => {
    const admin = await seedUser(c, "admin");
    const customer = await seedUser(c, "customer");
    const seeded = await seedLegacyDelivery(c, {
      adminId: admin,
      customerId: customer,
      deliveredAt: "2026-01-02T03:04:05.000Z",
      body: "Entrega manual entregada:\nComprobante de recarga: duplicado",
      withExistingDeliveryMessage: true,
    });

    await c.query(upSql);

    const rows = await c.query<{
      kind: string;
      sender_type: string;
      body: string;
      delivery_fields: unknown;
    }>(
      `SELECT kind, sender_type, body, delivery_fields
       FROM messages WHERE conversation_id = $1 ORDER BY id ASC`,
      [seeded.conversationId],
    );
    assert.equal(rows.rows.length, 1);
    assert.equal(rows.rows[0]!.kind, "delivery");
    assert.equal(rows.rows[0]!.sender_type, "admin");
    assert.equal(rows.rows[0]!.body, "Comprobante de recarga: existente");
    assert.deepEqual(rows.rows[0]!.delivery_fields, {
      kind: "fields",
      fields: [{ label: "Comprobante de recarga", value: "existente" }],
    });
  });
});

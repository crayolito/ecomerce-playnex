/**
 * AC-EM-15/AC-EM-19 — el correo de pedido no puede filtrar contenido entregado
 * ni datos de otro usuario. Nivel 3: `loadOrderEmailData` contra `playnex_test`.
 *
 * El sentinel se escribe en `deliveries.content_enc` e `order_items.input_data`;
 * si el lector tocara esas fuentes, aparecería en el resultado (o reventaría al
 * intentar descifrar bytes que no son un sobre válido).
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
import { loadOrderEmailData } from "../../src/features/checkout/lib/email/order-email-data.ts";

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

async function seedUser(
  c: PoolClient,
  input: { email?: string; fullName?: string | null } = {},
): Promise<string> {
  const id = randomUUID();
  await c.query(
    `INSERT INTO users (id, email, password_hash, full_name, role)
     VALUES ($1, $2, 'x', $3, 'customer')`,
    [id, input.email ?? `u-${id}@test.local`, input.fullName ?? null],
  );
  return id;
}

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

async function seedOrder(
  c: PoolClient,
  input: { userId?: string | null; guestEmail?: string | null; total: string },
): Promise<string> {
  const id = randomUUID();
  const isGuest = input.guestEmail != null;
  await c.query(
    `INSERT INTO orders
       (id, user_id, guest_email, buyer_type, status, price_audience, fx_rate_to_bob,
        subtotal, total, paid_at)
     VALUES ($1, $2, $3, $4, 'paid', 'client', 1, $5, $5, now())`,
    [id, input.userId ?? null, input.guestEmail ?? null, isGuest ? "guest" : "customer", input.total],
  );
  return id;
}

async function seedItem(
  c: PoolClient,
  input: {
    orderId: string;
    variantId: string;
    type: "own_stock" | "manual_chat";
    variantName: string;
    quantity: number;
    unitPrice: string;
    status: string;
    inputData?: Record<string, unknown>;
  },
): Promise<string> {
  const id = randomUUID();
  await c.query(
    `INSERT INTO order_items
       (id, order_id, variant_id, product_title, variant_name, fulfillment_type,
        quantity, list_price, unit_price, line_total, fulfillment_status, input_data)
     VALUES ($1, $2, $3, 'Recarga de prueba', $9, $4, $5::integer, $6::numeric, $6::numeric, $6::numeric * $5::integer, $7, $8::jsonb)`,
    [
      id,
      input.orderId,
      input.variantId,
      input.type,
      input.quantity,
      input.unitPrice,
      input.status,
      JSON.stringify(input.inputData ?? {}),
      input.variantName,
    ],
  );
  return id;
}

/** Entrega con bytes que NO son un sobre cifrado: descifrarlos reventaría. */
async function seedSentinelDelivery(c: PoolClient, orderItemId: string): Promise<void> {
  await c.query(
    `INSERT INTO deliveries (order_item_id, source, status, content_enc, delivered_at)
     VALUES ($1, 'own_stock', 'delivered', $2, now())`,
    [orderItemId, Buffer.from(SENTINEL, "utf8")],
  );
}

test("loadOrderEmailData: registrado, sin contenido entregado ni input_data", { skip: !hasDb }, async () => {
  const p = await pool();
  await withTestTransaction(p, async (c) => {
    await c.query(
      `INSERT INTO store_settings (id, support_email) VALUES (true, 'soporte@test.local')
       ON CONFLICT (id) DO UPDATE SET support_email = EXCLUDED.support_email`,
    );
    const userId = await seedUser(c, { fullName: "  Ana Pérez  " });
    const orderId = await seedOrder(c, { userId, total: "25.50" });
    const own = await seedVariant(c, "own_stock");
    const manual = await seedVariant(c, "manual_chat");
    const itemA = await seedItem(c, {
      orderId,
      variantId: own,
      type: "own_stock",
      variantName: "Variante oro",
      quantity: 1,
      unitPrice: "10.00",
      status: "delivered",
      inputData: { code: SENTINEL },
    });
    await seedItem(c, {
      orderId,
      variantId: manual,
      type: "manual_chat",
      variantName: "Variante manual",
      quantity: 1,
      unitPrice: "15.50",
      status: "awaiting_manual",
    });
    await seedSentinelDelivery(c, itemA);

    const data = await loadOrderEmailData(c, orderId);
    assert.ok(data);
    assert.equal(data.isGuest, false);
    assert.match(data.to, /^u-.*@test\.local$/);
    assert.equal(data.fullName, "Ana Pérez");
    assert.equal(data.orderTotal, "BOB 25.50");
    assert.equal(data.items.length, 2);
    // El orden de ítems es por `created_at` (empate) e id: se buscan por variante.
    const delivered = data.items.find((item) => item.variantName === "Variante oro");
    const pending = data.items.find((item) => item.variantName === "Variante manual");
    assert.deepEqual(delivered, {
      productTitle: "Recarga de prueba",
      variantName: "Variante oro",
      quantity: 1,
      lineTotal: "BOB 10.00",
      statusLabel: "Listo",
      deliveryLabel: "Entrega automática",
    });
    assert.equal(pending?.statusLabel, "En preparación");
    assert.equal(pending?.deliveryLabel, "Entrega manual");
    assert.equal(data.system.orderCode, data.orderCode);
    assert.equal(data.system.total, data.orderTotal);
    assert.equal(data.system.supportUrl, "http://localhost:3000/soporte");
    assert.equal(data.system.supportEmail, "soporte@test.local");

    const serialized = JSON.stringify(data);
    assert.equal(serialized.includes(SENTINEL), false);
    assert.equal(serialized.includes("input_data"), false);
    assert.equal(serialized.includes("failure_reason"), false);
  });
});

test("loadOrderEmailData: invitado usa guest_email y no filtra a otro usuario", { skip: !hasDb }, async () => {
  const p = await pool();
  await withTestTransaction(p, async (c) => {
    const otherUserId = await seedUser(c, { fullName: "Otra Persona" });
    const guestEmail = `guest-${randomUUID()}@test.local`;
    const orderId = await seedOrder(c, { guestEmail, total: "10.00" });
    const variantId = await seedVariant(c, "manual_chat");
    await seedItem(c, {
      orderId,
      variantId,
      type: "manual_chat",
      variantName: "Variante manual",
      quantity: 1,
      unitPrice: "10.00",
      status: "awaiting_manual",
    });

    const data = await loadOrderEmailData(c, orderId);
    assert.ok(data);
    assert.equal(data.isGuest, true);
    assert.equal(data.to, guestEmail);
    assert.equal(data.fullName, "");

    const other = await c.query<{ email: string }>(`SELECT email::text AS email FROM users WHERE id = $1`, [
      otherUserId,
    ]);
    assert.equal(JSON.stringify(data).includes(other.rows[0]!.email), false);
  });
});

test("loadOrderEmailData: sin destinatario devuelve to vacío y pedido inexistente null", { skip: !hasDb }, async () => {
  const p = await pool();
  await withTestTransaction(p, async (c) => {
    const userId = await seedUser(c, { email: "" });
    const orderId = await seedOrder(c, { userId, total: "5.00" });
    const data = await loadOrderEmailData(c, orderId);
    assert.ok(data);
    assert.equal(data.to, "");
    assert.equal(data.isGuest, false);

    const missing = await loadOrderEmailData(c, randomUUID());
    assert.equal(missing, null);
  });
});

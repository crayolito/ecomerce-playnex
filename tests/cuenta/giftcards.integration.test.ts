/**
 * U9 — `/cuenta/giftcards`: listado de contenido digital entregado (AC-P5).
 *
 * Runtime contra el esquema real: filtro por `fulfillment_type` digital +
 * `deliveries.status='delivered'` + `content_enc IS NOT NULL`, aislamiento por
 * usuario y allowlist del DTO (la lista nunca trae el contenido).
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
import type { Queryable } from "../../src/lib/db/queryable.ts";
import { loadAccountGiftcards } from "../../src/lib/account/queries/account-giftcards.ts";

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

function queryable(client: PoolClient): Queryable {
  return {
    query: ((text: string, params?: unknown[]) =>
      client.query(text, params)) as Queryable["query"],
  };
}

async function insertUser(db: Queryable): Promise<string> {
  const res = await db.query<{ id: string }>(
    `INSERT INTO users (email, password_hash, full_name, role)
     VALUES ($1, 'fixture-hash', 'Fixture Giftcards', 'customer')
     RETURNING id`,
    [`gift-${randomUUID()}@test.local`],
  );
  return res.rows[0].id;
}

async function seedVariant(db: Queryable): Promise<string> {
  const slug = `gift-${randomUUID()}`;
  const product = await db.query<{ id: string }>(
    `INSERT INTO products (title, slug, status) VALUES ($1, $2, 'active') RETURNING id`,
    [`Producto ${slug}`, slug],
  );
  const variant = await db.query<{ id: string }>(
    `INSERT INTO product_variants (product_id, name, fulfillment_type, price_mode, list_price, is_enabled)
     VALUES ($1, 'Base', 'own_stock', 'fixed', 100, true) RETURNING id`,
    [product.rows[0].id],
  );
  return variant.rows[0].id;
}

async function seedOrder(db: Queryable, userId: string, status = "completed"): Promise<string> {
  const order = await db.query<{ id: string }>(
    `INSERT INTO orders (
       user_id, buyer_type, status, currency, subtotal, discount_total, total,
       price_audience, fx_rate_to_bob
     ) VALUES ($1, 'customer', $2, 'BOB', 100, 0, 100, 'client', 6.96)
     RETURNING id`,
    [userId, status],
  );
  return order.rows[0].id;
}

type DeliveryState = "delivered" | "failed" | "pending";

/**
 * `content_enc` va con bytes opacos: el listado nunca descifra, sólo comprueba
 * que exista (AC-P5). El descifrado es del reveal, no de esta query.
 */
async function seedItem(
  db: Queryable,
  input: {
    orderId: string;
    variantId: string;
    fulfillmentType: "own_stock" | "manual_chat" | "provider_code" | "provider_topup";
    delivery: DeliveryState;
  },
): Promise<string> {
  const item = await db.query<{ id: string }>(
    `INSERT INTO order_items (
       order_id, variant_id, product_title, variant_name, fulfillment_type,
       quantity, list_price, unit_price, line_total, fulfillment_status
     ) VALUES ($1, $2, 'Producto Fixture', 'Base', $3, 1, 100, 100, 100, $4)
     RETURNING id`,
    [input.orderId, input.variantId, input.fulfillmentType, input.delivery === "delivered" ? "delivered" : "pending"],
  );
  const itemId = item.rows[0].id;

  await db.query(
    `INSERT INTO deliveries (order_item_id, source, status, content_enc, delivered_at)
     VALUES ($1, 'own_stock', $2, $3, $4)`,
    [
      itemId,
      input.delivery,
      Buffer.from("cifrado-opaco"),
      input.delivery === "delivered" ? new Date().toISOString() : null,
    ],
  );
  return itemId;
}

test("AC-P5: lista solo contenido digital entregado del usuario, sin contenido", async (t) => {
  if (!isHappyPathAvailable()) return t.skip("playnex_test no disponible");
  const pool = await testPool();
  await withTestTransaction(pool, async (c) => {
    const db = queryable(c);
    const owner = await insertUser(db);
    const stranger = await insertUser(db);
    const variantId = await seedVariant(db);

    const order = await seedOrder(db, owner);
    const digital = await seedItem(db, {
      orderId: order,
      variantId,
      fulfillmentType: "provider_code",
      delivery: "delivered",
    });
    // S6: la entrega manual `delivered` con contenido también aparece en
    // «Entregas digitales» (el reveal se autoriza igual que las demás).
    const manual = await seedItem(db, {
      orderId: order,
      variantId,
      fulfillmentType: "manual_chat",
      delivery: "delivered",
    });
    // Mismo usuario, entrega manual que no llegó a `delivered`.
    await seedItem(db, {
      orderId: order,
      variantId,
      fulfillmentType: "manual_chat",
      delivery: "failed",
    });
    // Mismo usuario, entrega que no llegó a `delivered`.
    await seedItem(db, {
      orderId: order,
      variantId,
      fulfillmentType: "own_stock",
      delivery: "failed",
    });
    // Pedido de otro usuario: nunca aparece.
    const strangerOrder = await seedOrder(db, stranger);
    await seedItem(db, {
      orderId: strangerOrder,
      variantId,
      fulfillmentType: "own_stock",
      delivery: "delivered",
    });
    await seedItem(db, {
      orderId: strangerOrder,
      variantId,
      fulfillmentType: "manual_chat",
      delivery: "delivered",
    });

    const list = await loadAccountGiftcards(db, owner);
    assert.equal(list.giftcards.length, 2);
    assert.deepEqual(
      list.giftcards.map((card) => card.orderItemId).sort(),
      [digital, manual].sort(),
    );
    for (const card of list.giftcards) {
      assert.equal(card.productTitle, "Producto Fixture");
      assert.equal(card.variantName, "Base");
      assert.equal(card.quantity, 1);
      assert.doesNotThrow(() => new Date(card.deliveredAt).toISOString());
      // Allowlist del DTO: la lista NUNCA trae el contenido.
      assert.deepEqual(Object.keys(card).sort(), [
        "deliveredAt",
        "orderItemId",
        "productTitle",
        "quantity",
        "variantName",
      ]);
    }
    assert.equal(JSON.stringify(list).includes("cifrado-opaco"), false);
  });
});

test("AC-P5: el listado se corta en 50 filas", async (t) => {
  if (!isHappyPathAvailable()) return t.skip("playnex_test no disponible");
  const pool = await testPool();
  await withTestTransaction(pool, async (c) => {
    const db = queryable(c);
    const owner = await insertUser(db);
    const variantId = await seedVariant(db);
    const order = await seedOrder(db, owner);

    for (let index = 0; index < 55; index += 1) {
      await seedItem(db, {
        orderId: order,
        variantId,
        fulfillmentType: "own_stock",
        delivery: "delivered",
      });
    }

    const list = await loadAccountGiftcards(db, owner);
    assert.equal(list.giftcards.length, 50);
  });
});

/**
 * U5/U7/U8 — integración real contra `playnex_test` (gated sin DATABASE_URL_TEST).
 * TX-Release, entrega manual, retry/liberación y vista cliente con allowlist.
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
import { BusinessError } from "../../src/lib/errors/problem.ts";
import { generateOpaqueToken } from "../../src/lib/tokens/opaque-token.ts";
import { consumeRelease } from "../../src/features/entrega/application/consume-release.ts";
import { deliverManual } from "../../src/features/entrega/application/deliver-manual.ts";
import {
  deliverManualPool,
  listManualPoolUnitsForDelivery,
} from "../../src/features/entrega/application/manual-pool-delivery.ts";
import { retryFailedItem } from "../../src/features/entrega/application/retry-failed-item.ts";
import { releaseFailedItemStock } from "../../src/features/entrega/application/release-failed-item-stock.ts";
import { completeProviderDelivery } from "../../src/features/entrega/application/complete-provider-delivery.ts";
import { getOrderDeliveryView } from "../../src/features/entrega/application/get-order-delivery-view.ts";
import {
  listAdminDeliveryItemsByOrderIds,
  listAdminDeliveryQueue,
} from "../../src/features/entrega/data/admin-queue.ts";
import { openContent, sealContent } from "../../src/features/entrega/infra/keyring.ts";

const KEY = randomBytes(32);
const KEYRING = Buffer.concat([Buffer.from([1]), Buffer.from([1]), KEY]).toString("base64");
process.env.PLAYNEX_DATA_KEYRING = KEYRING;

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

async function seedUser(c: PoolClient, role: "customer" | "admin" = "customer"): Promise<string> {
  const id = randomUUID();
  await c.query(
    `INSERT INTO users (id, email, password_hash, role) VALUES ($1, $2, 'x', $3)`,
    [id, `u-${id}@test.local`, role],
  );
  return id;
}

async function seedVariant(
  c: PoolClient,
  type: FulfillmentType,
  provider = "vemper",
  manualFulfillmentType: "account_pool" | "code_pool" | "manual_topup" | null = null,
): Promise<string> {
  const productId = randomUUID();
  await c.query(
    `INSERT INTO products
       (id, title, slug, status, manual_fulfillment_type)
     VALUES ($1, $2, $3, 'active', $4)`,
    [productId, `P ${productId}`, `p-${productId}`, manualFulfillmentType],
  );
  const variantId = randomUUID();
  if (type === "provider_code") {
    const providerVariantId = randomUUID();
    await c.query(
      `INSERT INTO provider_variants (id, provider, external_price_id, cost, is_active)
       VALUES ($1, $2, $3, 1, true)`,
      [providerVariantId, provider, `ext-${providerVariantId}`],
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

async function seedOrder(
  c: PoolClient,
  input: {
    userId?: string | null;
    guestEmail?: string | null;
    accessTokenHash?: Buffer | null;
  } = {},
): Promise<string> {
  const id = randomUUID();
  const guest = input.guestEmail != null;
  await c.query(
    `INSERT INTO orders
       (id, user_id, guest_email, buyer_type, access_token_hash, status,
        price_audience, fx_rate_to_bob, subtotal, total, paid_at)
     VALUES ($1, $2, $3, $4, $5, 'paid', 'client', 1, 10, 10, now())`,
    [
      id,
      input.userId ?? null,
      input.guestEmail ?? null,
      guest ? "guest" : "customer",
      input.accessTokenHash ?? null,
    ],
  );
  return id;
}

async function seedItem(
  c: PoolClient,
  input: {
    orderId: string;
    variantId: string;
    type: FulfillmentType;
    quantity?: number;
    status?: string;
    failureReason?: string | null;
  },
): Promise<string> {
  const id = randomUUID();
  const qty = input.quantity ?? 1;
  await c.query(
    `INSERT INTO order_items
       (id, order_id, variant_id, product_title, variant_name, fulfillment_type,
        quantity, list_price, unit_price, line_total, fulfillment_status, failure_reason)
     VALUES ($1, $2, $3, 'Producto', 'Variante', $4, $5, 10, 10, $6, $7, $8)`,
    [
      id,
      input.orderId,
      input.variantId,
      input.type,
      qty,
      10 * qty,
      input.status ?? "pending",
      input.failureReason ?? null,
    ],
  );
  return id;
}

async function seedUnit(
  c: PoolClient,
  input: {
    variantId: string;
    orderItemId: string;
    payload: unknown;
    raw?: Buffer;
    status?: "reserved" | "available" | "delivered";
  },
): Promise<string> {
  const id = randomUUID();
  const blob = input.raw ?? sealContent(input.payload);
  await c.query(
    `INSERT INTO stock_units
       (id, variant_id, payload_enc, content_hash, status, order_item_id, reserved_until, delivered_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
    [
      id,
      input.variantId,
      blob,
      randomBytes(32),
      input.status ?? "reserved",
      input.status === "available" ? null : input.orderItemId,
      input.status === "available" || input.status === "delivered" ? null : new Date(Date.now() + 600_000),
      input.status === "delivered" ? new Date() : null,
    ],
  );
  return id;
}

function isCode(code: string) {
  return (error: unknown) => error instanceof BusinessError && error.code === code;
}

test("release own_stock: entrega exacta, pedido completed y duplicado no-op", { skip: !hasDb }, async () => {
  const p = await pool();
  await withTestTransaction(p, async (c) => {
    const user = await seedUser(c);
    const orderId = await seedOrder(c, { userId: user });
    const variantId = await seedVariant(c, "own_stock");
    const itemId = await seedItem(c, { orderId, variantId, type: "own_stock", quantity: 2 });
    await seedUnit(c, { variantId, orderItemId: itemId, payload: { user: "a" } });
    await seedUnit(c, { variantId, orderItemId: itemId, payload: { user: "b" } });

    const first = await consumeRelease(c, { payload: { orderId, via: "test" } });
    assert.equal(first.delivered, 1);

    const delivery = await c.query<{ content_enc: Buffer; source: string }>(
      `SELECT content_enc, source FROM deliveries WHERE order_item_id = $1`,
      [itemId],
    );
    assert.equal(delivery.rows.length, 1);
    assert.equal(delivery.rows[0].source, "own_stock");
    assert.match(delivery.rows[0].content_enc.toString("latin1"), /./);

    const units = await c.query<{ status: string }>(
      `SELECT status FROM stock_units WHERE order_item_id = $1`,
      [itemId],
    );
    assert.deepEqual(units.rows.map((r) => r.status), ["delivered", "delivered"]);

    const order = await c.query<{ status: string; completed_at: Date | null }>(
      `SELECT status, completed_at FROM orders WHERE id = $1`,
      [orderId],
    );
    assert.equal(order.rows[0].status, "completed");
    assert.ok(order.rows[0].completed_at);

    const second = await consumeRelease(c, { payload: { orderId, via: "test" } });
    assert.equal(second.kind, "noop");
    const count = await c.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM deliveries WHERE order_item_id = $1`,
      [itemId],
    );
    assert.equal(count.rows[0].n, 1);
  });
});

test("release own_stock: faltante ⇒ failed sin entrega parcial y unidades intactas", { skip: !hasDb }, async () => {
  const p = await pool();
  await withTestTransaction(p, async (c) => {
    const user = await seedUser(c);
    const orderId = await seedOrder(c, { userId: user });
    const variantId = await seedVariant(c, "own_stock");
    const itemId = await seedItem(c, { orderId, variantId, type: "own_stock", quantity: 2 });
    await seedUnit(c, { variantId, orderItemId: itemId, payload: { user: "a" } });

    await consumeRelease(c, { payload: { orderId, via: "test" } });
    const item = await c.query<{ fulfillment_status: string; failure_reason: string }>(
      `SELECT fulfillment_status, failure_reason FROM order_items WHERE id = $1`,
      [itemId],
    );
    assert.equal(item.rows[0].fulfillment_status, "failed");
    assert.equal(item.rows[0].failure_reason, "OWN_STOCK_UNIT_COUNT_MISMATCH");
    const delivery = await c.query(`SELECT 1 FROM deliveries WHERE order_item_id = $1`, [itemId]);
    assert.equal(delivery.rows.length, 0);
    const unit = await c.query<{ status: string }>(
      `SELECT status FROM stock_units WHERE order_item_id = $1`,
      [itemId],
    );
    assert.equal(unit.rows[0].status, "reserved");
    const order = await c.query<{ needs_attention: boolean; status: string }>(
      `SELECT needs_attention, status FROM orders WHERE id = $1`,
      [orderId],
    );
    assert.equal(order.rows[0].needs_attention, true);
    assert.equal(order.rows[0].status, "fulfilling");
  });
});

test("release own_stock: blob corrupto ⇒ OWN_STOCK_PAYLOAD_INVALID", { skip: !hasDb }, async () => {
  const p = await pool();
  await withTestTransaction(p, async (c) => {
    const user = await seedUser(c);
    const orderId = await seedOrder(c, { userId: user });
    const variantId = await seedVariant(c, "own_stock");
    const itemId = await seedItem(c, { orderId, variantId, type: "own_stock" });
    await seedUnit(c, { variantId, orderItemId: itemId, raw: randomBytes(40), payload: null });

    await consumeRelease(c, { payload: { orderId, via: "test" } });
    const item = await c.query<{ fulfillment_status: string; failure_reason: string }>(
      `SELECT fulfillment_status, failure_reason FROM order_items WHERE id = $1`,
      [itemId],
    );
    assert.equal(item.rows[0].fulfillment_status, "failed");
    assert.equal(item.rows[0].failure_reason, "OWN_STOCK_PAYLOAD_INVALID");
  });
});

test("provider sin puerto activo ⇒ failed PROVIDER_PORT_UNAVAILABLE, sin intents", { skip: !hasDb }, async () => {
  const p = await pool();
  await withTestTransaction(p, async (c) => {
    const user = await seedUser(c);
    const orderId = await seedOrder(c, { userId: user });
    const variantId = await seedVariant(c, "provider_code");
    const itemId = await seedItem(c, { orderId, variantId, type: "provider_code" });

    await consumeRelease(c, { payload: { orderId, via: "test" } });
    const item = await c.query<{ fulfillment_status: string; failure_reason: string }>(
      `SELECT fulfillment_status, failure_reason FROM order_items WHERE id = $1`,
      [itemId],
    );
    assert.equal(item.rows[0].fulfillment_status, "failed");
    assert.equal(item.rows[0].failure_reason, "PROVIDER_PORT_UNAVAILABLE");
    const intents = await c.query(`SELECT 1 FROM provider_orders WHERE order_item_id = $1`, [itemId]);
    assert.equal(intents.rows.length, 0);
  });
});

test("provider: isAvailable recibe el proveedor de la variante y el intent lo persiste (A-1/A-2)", { skip: !hasDb }, async () => {
  const p = await pool();
  await withTestTransaction(p, async (c) => {
    const user = await seedUser(c);
    const orderId = await seedOrder(c, { userId: user });
    const variantId = await seedVariant(c, "provider_code", "zonamovie");
    const itemId = await seedItem(c, { orderId, variantId, type: "provider_code" });

    const seen: string[] = [];
    const port = {
      isAvailable: (provider: string) => {
        seen.push(provider);
        return provider === "zonamovie";
      },
      fulfill: async () => ({ kind: "pending" as const, externalOrderId: null }),
    };

    const outcome = await consumeRelease(c, {
      payload: { orderId, via: "test" },
      providerPort: port,
    });

    assert.deepEqual(seen, ["zonamovie"]);
    assert.equal(outcome.providerIntents, 1);
    const intents = await c.query<{ provider: string; status: string }>(
      `SELECT provider, status FROM provider_orders WHERE order_item_id = $1`,
      [itemId],
    );
    assert.deepEqual(intents.rows, [{ provider: "zonamovie", status: "pending" }]);
  });
});

test("entrega manual: delivered_by de sesión, audit sin contenido y cierra solicitud", { skip: !hasDb }, async () => {
  const p = await pool();
  await withTestTransaction(p, async (c) => {
    const user = await seedUser(c);
    const admin = await seedUser(c, "admin");
    const orderId = await seedOrder(c, { userId: user });
    const variantId = await seedVariant(c, "manual_chat");
    const itemId = await seedItem(c, { orderId, variantId, type: "manual_chat" });

    await consumeRelease(c, { payload: { orderId, via: "test" } });
    await c.query(
      `INSERT INTO conversations (user_id, order_id, order_item_id, topic, status)
       VALUES ($1, $2, $3, 'manual_request', 'open')`,
      [user, orderId, itemId],
    );

    const out = await deliverManual(c, {
      itemId,
      actorUserId: admin,
      fields: [{ label: "Usuario", value: "secreto-123" }],
      ip: "203.0.113.9",
    });
    assert.ok(out.deliveryId);

    const delivery = await c.query<{ source: string; delivered_by: string }>(
      `SELECT source, delivered_by FROM deliveries WHERE id = $1`,
      [out.deliveryId],
    );
    assert.equal(delivery.rows[0].source, "admin_manual");
    assert.equal(delivery.rows[0].delivered_by, admin);

    const audit = await c.query<{ after: unknown }>(
      `SELECT after FROM audit_log WHERE action = 'delivery.manual' AND entity_id = $1`,
      [itemId],
    );
    assert.equal(audit.rows.length, 1);
    const serialized = JSON.stringify(audit.rows[0].after);
    assert.equal(serialized.includes("secreto-123"), false);
    assert.equal(serialized.includes("content"), false);

    const conv = await c.query<{ status: string }>(
      `SELECT status FROM conversations WHERE order_item_id = $1`,
      [itemId],
    );
    assert.equal(conv.rows[0].status, "closed");

    await assert.rejects(
      deliverManual(c, {
        itemId,
        actorUserId: admin,
        fields: [{ label: "Usuario", value: "x" }],
        ip: null,
      }),
      isCode("DELIVERY_ALREADY_DONE"),
    );
  });
});

test("recarga manual: referencia se guarda y publica en pedido/chat", { skip: !hasDb }, async () => {
  const p = await pool();
  await withTestTransaction(p, async (c) => {
    const user = await seedUser(c);
    const admin = await seedUser(c, "admin");
    const orderId = await seedOrder(c, { userId: user });
    const variantId = await seedVariant(c, "manual_chat", "vemper", "manual_topup");
    const itemId = await seedItem(c, { orderId, variantId, type: "manual_chat" });
    await c.query(
      `UPDATE order_items SET input_data = $2::jsonb WHERE id = $1`,
      [itemId, JSON.stringify({ playerId: "player-123", region: "latam", ignored: 42 })],
    );
    await consumeRelease(c, { payload: { orderId, via: "test" } });

    const adminItems = await listAdminDeliveryItemsByOrderIds(c, [orderId]);
    assert.deepEqual(adminItems.get(orderId)?.[0].buyerInputFields, [
      { label: "region", value: "latam" },
      { label: "playerId", value: "player-123" },
    ]);

    await assert.rejects(
      deliverManual(c, {
        itemId,
        actorUserId: admin,
        fields: [{ label: "Código", value: "sin referencia" }],
        ip: null,
      }),
      isCode("DELIVERY_ITEM_NOT_MANUAL"),
    );

    const reference = "recarga-ref-2026-001";
    const delivered = await deliverManual(c, {
      itemId,
      actorUserId: admin,
      fields: [{ label: "Referencia de recarga", value: reference }],
      manualFulfillmentType: "manual_topup",
      ip: null,
    });

    const chat = await c.query<{ body: string }>(
      `SELECT m.body FROM messages m
       JOIN conversations co ON co.id = m.conversation_id
       WHERE co.order_item_id = $1 AND m.sender_type = 'system'`,
      [itemId],
    );
    assert.equal(chat.rows.length, 1);
    assert.match(chat.rows[0].body, /Referencia de recarga: recarga-ref-2026-001/);
    const delivery = await c.query<{ source: string; delivered_by: string }>(
      `SELECT source, delivered_by FROM deliveries WHERE id = $1`,
      [delivered.deliveryId],
    );
    assert.deepEqual(delivery.rows[0], { source: "admin_manual", delivered_by: admin });
  });
});

test("pool manual: admin selecciona unidad reservada y entrega única en pedido/chat", { skip: !hasDb }, async () => {
  const p = await pool();
  await withTestTransaction(p, async (c) => {
    const user = await seedUser(c);
    const admin = await seedUser(c, "admin");
    const orderId = await seedOrder(c, { userId: user });
    const variantId = await seedVariant(c, "own_stock", "vemper", "account_pool");
    const itemId = await seedItem(c, {
      orderId,
      variantId,
      type: "own_stock",
      status: "reserved",
    });
    const unitId = randomUUID();
    const secretValue = "secreto-pool-para-cliente";
    await c.query(
      `INSERT INTO stock_units
         (id, variant_id, payload_enc, content_hash, status, order_item_id, reserved_until)
       VALUES ($1, $2, $3, $4, 'reserved', $5, now() + interval '10 minutes')`,
      [
        unitId,
        variantId,
        sealContent({
          v: 1,
          fields: [
            { label: "Correo", value: "cliente@test.local" },
            { label: "Contraseña", value: secretValue },
          ],
        }),
        randomBytes(32),
        itemId,
      ],
    );
    await c.query(
      `INSERT INTO conversations (user_id, order_id, order_item_id, topic, status)
       VALUES ($1, $2, $3, 'manual_request', 'open')`,
      [user, orderId, itemId],
    );

    const release = await consumeRelease(c, { payload: { orderId, via: "test" } });
    assert.equal(release.awaitingManual, 1);
    const options = await listManualPoolUnitsForDelivery(c, itemId);
    assert.deepEqual(options, [
      {
        id: unitId,
        fields: [
          { label: "Correo", value: "cliente@test.local" },
          { label: "Contraseña", value: secretValue },
        ],
      },
    ]);

    await assert.rejects(
      deliverManualPool(c, {
        itemId,
        unitIds: [randomUUID()],
        actorUserId: admin,
        ip: null,
      }),
      isCode("DELIVERY_CONTENT_INVALID"),
    );
    const stillReserved = await c.query<{ status: string }>(
      `SELECT status FROM stock_units WHERE id = $1`,
      [unitId],
    );
    assert.equal(stillReserved.rows[0].status, "reserved");

    const delivered = await deliverManualPool(c, {
      itemId,
      unitIds: [unitId],
      actorUserId: admin,
      ip: "203.0.113.10",
    });
    const delivery = await c.query<{ source: string; delivered_by: string }>(
      `SELECT source, delivered_by FROM deliveries WHERE id = $1`,
      [delivered.deliveryId],
    );
    assert.deepEqual(delivery.rows[0], { source: "own_stock", delivered_by: admin });
    const finalItem = await c.query<{ fulfillment_status: string }>(
      `SELECT fulfillment_status FROM order_items WHERE id = $1`,
      [itemId],
    );
    assert.equal(finalItem.rows[0].fulfillment_status, "delivered");
    const finalOrder = await c.query<{ status: string }>(
      `SELECT status FROM orders WHERE id = $1`,
      [orderId],
    );
    assert.equal(finalOrder.rows[0].status, "completed");
    const finalUnit = await c.query<{ status: string }>(
      `SELECT status FROM stock_units WHERE id = $1`,
      [unitId],
    );
    assert.equal(finalUnit.rows[0].status, "delivered");

    const chat = await c.query<{ body: string }>(
      `SELECT m.body FROM messages m
       JOIN conversations co ON co.id = m.conversation_id
       WHERE co.order_item_id = $1 AND m.sender_type = 'system'`,
      [itemId],
    );
    assert.equal(chat.rows.length, 1);
    assert.match(chat.rows[0].body, /Correo: cliente@test\.local/);
    assert.match(chat.rows[0].body, /Contraseña: secreto-pool-para-cliente/);
    const conversation = await c.query<{ status: string; closed_by_type: string }>(
      `SELECT status, closed_by_type FROM conversations WHERE order_item_id = $1`,
      [itemId],
    );
    assert.deepEqual(conversation.rows[0], { status: "closed", closed_by_type: "system" });

    const audit = await c.query<{ after: unknown }>(
      `SELECT after FROM audit_log WHERE action = 'delivery.manual' AND entity_id = $1`,
      [itemId],
    );
    assert.equal(audit.rows.length, 1);
    assert.equal(JSON.stringify(audit.rows[0].after).includes(secretValue), false);

    await assert.rejects(
      deliverManualPool(c, {
        itemId,
        unitIds: [unitId],
        actorUserId: admin,
        ip: null,
      }),
      isCode("DELIVERY_ALREADY_DONE"),
    );
    const deliveries = await c.query<{ count: string }>(
      `SELECT count(*)::text AS count FROM deliveries WHERE order_item_id = $1`,
      [itemId],
    );
    assert.equal(deliveries.rows[0].count, "1");
  });
});

test("pool manual: rechaza tipo, estado, reserva y selección inválidos", { skip: !hasDb }, async () => {
  const p = await pool();
  await withTestTransaction(p, async (c) => {
    const user = await seedUser(c);
    const orderId = await seedOrder(c, { userId: user });

    const missingItemId = randomUUID();
    await assert.rejects(
      listManualPoolUnitsForDelivery(c, missingItemId),
      isCode("DELIVERY_ITEM_NOT_MANUAL"),
    );

    const legacyVariantId = await seedVariant(c, "own_stock");
    const legacyItemId = await seedItem(c, {
      orderId,
      variantId: legacyVariantId,
      type: "own_stock",
      status: "awaiting_manual",
    });
    await assert.rejects(
      listManualPoolUnitsForDelivery(c, legacyItemId),
      isCode("DELIVERY_ITEM_NOT_MANUAL"),
    );

    const poolVariantId = await seedVariant(c, "own_stock", "vemper", "code_pool");
    const nonAwaitingItemId = await seedItem(c, {
      orderId,
      variantId: poolVariantId,
      type: "own_stock",
      status: "reserved",
    });
    await assert.rejects(
      listManualPoolUnitsForDelivery(c, nonAwaitingItemId),
      isCode("DELIVERY_ITEM_NOT_MANUAL"),
    );

    const emptyItemId = await seedItem(c, {
      orderId,
      variantId: poolVariantId,
      type: "own_stock",
      status: "awaiting_manual",
    });
    await assert.rejects(
      listManualPoolUnitsForDelivery(c, emptyItemId),
      isCode("DELIVERY_CONTENT_INVALID"),
    );

    const corruptedItemId = await seedItem(c, {
      orderId,
      variantId: poolVariantId,
      type: "own_stock",
      status: "awaiting_manual",
    });
    await seedUnit(c, {
      variantId: poolVariantId,
      orderItemId: corruptedItemId,
      payload: null,
      raw: Buffer.from("invalid encrypted payload"),
    });
    await assert.rejects(
      listManualPoolUnitsForDelivery(c, corruptedItemId),
      isCode("DELIVERY_CONTENT_INVALID"),
    );

    const quantityItemId = await seedItem(c, {
      orderId,
      variantId: poolVariantId,
      type: "own_stock",
      quantity: 2,
      status: "awaiting_manual",
    });
    const firstUnitId = await seedUnit(c, {
      variantId: poolVariantId,
      orderItemId: quantityItemId,
      payload: { code: "CODE-1" },
    });
    const secondUnitId = await seedUnit(c, {
      variantId: poolVariantId,
      orderItemId: quantityItemId,
      payload: { code: "CODE-2" },
    });
    const admin = await seedUser(c, "admin");
    await assert.rejects(
      deliverManualPool(c, {
        itemId: quantityItemId,
        unitIds: [firstUnitId, firstUnitId],
        actorUserId: admin,
        ip: null,
      }),
      isCode("DELIVERY_CONTENT_INVALID"),
    );
    await assert.rejects(
      deliverManualPool(c, {
        itemId: quantityItemId,
        unitIds: [firstUnitId],
        actorUserId: admin,
        ip: null,
      }),
      isCode("DELIVERY_CONTENT_INVALID"),
    );
    await assert.rejects(
      deliverManualPool(c, {
        itemId: quantityItemId,
        unitIds: [firstUnitId, randomUUID()],
        actorUserId: admin,
        ip: null,
      }),
      isCode("DELIVERY_CONTENT_INVALID"),
    );
    const units = await c.query<{ id: string; status: string }>(
      `SELECT id, status FROM stock_units WHERE order_item_id = $1 ORDER BY id`,
      [quantityItemId],
    );
    assert.deepEqual(
      units.rows,
      [
        { id: firstUnitId, status: "reserved" },
        { id: secondUnitId, status: "reserved" },
      ].sort((a, b) => a.id.localeCompare(b.id)),
    );
  });
});

test("pool manual: entrega la cantidad seleccionada y publica el mismo contenido", { skip: !hasDb }, async () => {
  const p = await pool();
  await withTestTransaction(p, async (c) => {
    const user = await seedUser(c);
    const admin = await seedUser(c, "admin");
    const orderId = await seedOrder(c, { userId: user });
    const variantId = await seedVariant(c, "own_stock", "vemper", "account_pool");
    const itemId = await seedItem(c, {
      orderId,
      variantId,
      type: "own_stock",
      quantity: 2,
      status: "awaiting_manual",
    });
    const firstPayload = {
      v: 1,
      fields: [
        { label: "Correo", value: "primera@test.local" },
        { label: "Contraseña", value: "secreto-uno" },
      ],
    };
    const secondPayload = {
      v: 1,
      fields: [
        { label: "Correo", value: "segunda@test.local" },
        { label: "Contraseña", value: "secreto-dos" },
      ],
    };
    const firstUnitId = await seedUnit(c, {
      variantId,
      orderItemId: itemId,
      payload: firstPayload,
    });
    const secondUnitId = await seedUnit(c, {
      variantId,
      orderItemId: itemId,
      payload: secondPayload,
    });
    const conversationId = (
      await c.query<{ id: string }>(
        `INSERT INTO conversations (user_id, order_id, order_item_id, topic, status)
       VALUES ($1, $2, $3, 'manual_request', 'open')
       RETURNING id`,
        [user, orderId, itemId],
      )
    ).rows[0].id;

    const correlationId = "corr-pool-delivery-test";
    const result = await deliverManualPool(c, {
      itemId,
      unitIds: [secondUnitId, firstUnitId],
      actorUserId: admin,
      ip: null,
      correlationId,
    });
    assert.equal(result.orderId, orderId);
    assert.equal(result.itemId, itemId);
    assert.ok(result.deliveryId);

    const delivery = await c.query<{ source: string; content_enc: Buffer }>(
      `SELECT source, content_enc FROM deliveries WHERE id = $1`,
      [result.deliveryId],
    );
    assert.equal(delivery.rows[0].source, "own_stock");
    assert.deepEqual(openContent(delivery.rows[0].content_enc).value, {
      v: 1,
      kind: "stock",
      units: [secondPayload, firstPayload],
    });

    const chat = await c.query<{ body: string }>(
      `SELECT m.body FROM messages m
       JOIN conversations co ON co.id = m.conversation_id
       WHERE co.order_item_id = $1 AND m.sender_type = 'system'`,
      [itemId],
    );
    assert.equal(chat.rows.length, 1);
    assert.match(chat.rows[0].body, /Unidad 1 · Correo: segunda@test\.local/);
    assert.match(chat.rows[0].body, /Unidad 2 · Correo: primera@test\.local/);
    assert.match(chat.rows[0].body, /Contraseña: secreto-dos/);
    assert.match(chat.rows[0].body, /Contraseña: secreto-uno/);

    const order = await c.query<{ status: string }>(
      `SELECT status FROM orders WHERE id = $1`,
      [orderId],
    );
    assert.equal(order.rows[0].status, "completed");
    const conversation = await c.query<{ status: string; closed_by_type: string }>(
      `SELECT status, closed_by_type FROM conversations WHERE order_item_id = $1`,
      [itemId],
    );
    assert.deepEqual(conversation.rows[0], { status: "closed", closed_by_type: "system" });
    const audit = await c.query<{
      actor_type: string;
      actor_user_id: string;
      action: string;
      entity_type: string;
      entity_id: string;
      after: { deliveryId: string; unitCount: number };
      correlation_id: string | null;
    }>(
      `SELECT actor_type, actor_user_id, action, entity_type, entity_id, after, correlation_id
         FROM audit_log
        WHERE action = 'delivery.manual' AND entity_id = $1`,
      [itemId],
    );
    assert.deepEqual(audit.rows[0], {
      actor_type: "user",
      actor_user_id: admin,
      action: "delivery.manual",
      entity_type: "order_item",
      entity_id: itemId,
      after: { deliveryId: result.deliveryId, unitCount: 2 },
      correlation_id: correlationId,
    });
    const closeAudit = await c.query<{ correlation_id: string | null }>(
      `SELECT correlation_id
         FROM audit_log
        WHERE action = 'chat.conversation_closed' AND entity_id = $1`,
      [conversationId],
    );
    assert.deepEqual(closeAudit.rows, [{ correlation_id: correlationId }]);
  });
});

test("pool manual: pedido sigue fulfilling mientras otro ítem está pendiente", { skip: !hasDb }, async () => {
  const p = await pool();
  await withTestTransaction(p, async (c) => {
    const user = await seedUser(c);
    const admin = await seedUser(c, "admin");
    const orderId = await seedOrder(c, { userId: user });
    const poolVariantId = await seedVariant(c, "own_stock", "vemper", "code_pool");
    const itemId = await seedItem(c, {
      orderId,
      variantId: poolVariantId,
      type: "own_stock",
      status: "awaiting_manual",
    });
    const siblingVariantId = await seedVariant(c, "own_stock");
    const siblingId = await seedItem(c, {
      orderId,
      variantId: siblingVariantId,
      type: "own_stock",
      status: "pending",
    });
    const unitId = await seedUnit(c, {
      variantId: poolVariantId,
      orderItemId: itemId,
      payload: { code: "PARTIAL-ORDER-CODE" },
    });

    await deliverManualPool(c, {
      itemId,
      unitIds: [unitId],
      actorUserId: admin,
      ip: null,
    });

    const order = await c.query<{ status: string; completed_at: Date | null }>(
      `SELECT status, completed_at FROM orders WHERE id = $1`,
      [orderId],
    );
    const sibling = await c.query<{ fulfillment_status: string }>(
      `SELECT fulfillment_status FROM order_items WHERE id = $1`,
      [siblingId],
    );
    assert.equal(order.rows[0].status, "fulfilling");
    assert.equal(order.rows[0].completed_at, null);
    assert.equal(sibling.rows[0].fulfillment_status, "pending");
  });
});

test("pool manual: error intermedio revierte entrega y permite reintentar sin perder stock", { skip: !hasDb }, async () => {
  const p = await pool();
  const seedClient = await p.connect();
  const userIds: string[] = [];
  const orderIds: string[] = [];
  const variantIds: string[] = [];
  const productIds: string[] = [];
  const itemId = randomUUID();
  const unitId = randomUUID();

  try {
    await seedClient.query("BEGIN");
    const adminId = await seedUser(seedClient, "admin");
    userIds.push(adminId);
    const orderId = await seedOrder(seedClient, {
      guestEmail: `manual-pool-recovery-${randomUUID()}@test.local`,
    });
    orderIds.push(orderId);
    const variantId = await seedVariant(seedClient, "own_stock", "vemper", "code_pool");
    variantIds.push(variantId);
    const productId = (
      await seedClient.query<{ product_id: string }>(
        `SELECT product_id FROM product_variants WHERE id = $1`,
        [variantId],
      )
    ).rows[0].product_id;
    productIds.push(productId);
    await seedClient.query(
      `INSERT INTO order_items
         (id, order_id, variant_id, product_title, variant_name, fulfillment_type,
          quantity, list_price, unit_price, line_total, fulfillment_status)
       VALUES ($1, $2, $3, 'Pool', 'Código', 'own_stock', 1, 10, 10, 10, 'awaiting_manual')`,
      [itemId, orderId, variantId],
    );
    await seedClient.query(
      `INSERT INTO stock_units
         (id, variant_id, payload_enc, content_hash, status, order_item_id, reserved_until)
       VALUES ($1, $2, $3, $4, 'reserved', $5, now() + interval '10 minutes')`,
      [unitId, variantId, sealContent({ code: "RECOVERY-CODE" }), randomBytes(32), itemId],
    );
    await seedClient.query("COMMIT");
  } catch (error) {
    await seedClient.query("ROLLBACK");
    throw error;
  } finally {
    seedClient.release();
  }

  const deliveryClient = await p.connect();
  try {
    await deliveryClient.query("BEGIN");
    try {
      const actorUserId = userIds[0];
      assert.ok(actorUserId);
      await assert.rejects(
        deliverManualPool(deliveryClient, {
          itemId,
          unitIds: [unitId],
          actorUserId,
          ip: "not-an-ip",
        }),
        (error: unknown) =>
          typeof error === "object" &&
          error !== null &&
          "code" in error &&
          error.code === "22P02",
      );
    } finally {
      await deliveryClient.query("ROLLBACK");
    }
  } finally {
    deliveryClient.release();
  }

  try {
    const deliveries = await p.query<{ count: string }>(
      `SELECT count(*)::text AS count FROM deliveries WHERE order_item_id = $1`,
      [itemId],
    );
    const item = await p.query<{ fulfillment_status: string }>(
      `SELECT fulfillment_status FROM order_items WHERE id = $1`,
      [itemId],
    );
    const unit = await p.query<{ status: string }>(
      `SELECT status FROM stock_units WHERE id = $1`,
      [unitId],
    );
    assert.equal(deliveries.rows[0].count, "0");
    assert.equal(item.rows[0].fulfillment_status, "awaiting_manual");
    assert.equal(unit.rows[0].status, "reserved");
  } finally {
    await p.query(`DELETE FROM deliveries WHERE order_item_id = $1`, [itemId]);
    await p.query(`DELETE FROM stock_units WHERE order_item_id = $1`, [itemId]);
    await p.query(`DELETE FROM order_items WHERE id = $1`, [itemId]);
    await p.query(`DELETE FROM orders WHERE id = ANY($1::uuid[])`, [orderIds]);
    await p.query(`DELETE FROM product_variants WHERE id = ANY($1::uuid[])`, [variantIds]);
    await p.query(`DELETE FROM products WHERE id = ANY($1::uuid[])`, [productIds]);
    await p.query(`DELETE FROM users WHERE id = ANY($1::uuid[])`, [userIds]);
  }
});

test("pool manual: dos entregas concurrentes producen una sola unidad y un solo efecto", { skip: !hasDb }, async () => {
  const p = await pool();
  const seedClient = await p.connect();
  const orderItemId = randomUUID();
  const unitId = randomUUID();
  const orderId = randomUUID();
  const variantId = randomUUID();
  const productId = randomUUID();
  const adminId = "00000000-0000-4000-8000-000000000841";

  try {
    await seedClient.query("BEGIN");
    await seedClient.query(
      `INSERT INTO users (id, email, password_hash, role)
       VALUES ($1, 'manual-pool-concurrency-admin@test.local', 'x', 'admin')
       ON CONFLICT (id) DO NOTHING`,
      [adminId],
    );
    const adminRole = await seedClient.query<{ role: string }>(
      `SELECT role FROM users WHERE id = $1`,
      [adminId],
    );
    assert.equal(adminRole.rows[0]?.role, "admin");
    await seedClient.query(
      `INSERT INTO products
         (id, title, slug, status, manual_fulfillment_type)
       VALUES ($1, $2, $3, 'active', 'code_pool')`,
      [productId, `P ${productId}`, `p-${productId}`],
    );
    await seedClient.query(
      `INSERT INTO product_variants
         (id, product_id, name, fulfillment_type, price_mode, list_price, is_enabled)
       VALUES ($1, $2, 'v', 'own_stock', 'fixed', 10, true)`,
      [variantId, productId],
    );
    await seedClient.query(
      `INSERT INTO orders
         (id, guest_email, buyer_type, status, price_audience, fx_rate_to_bob,
          subtotal, total, paid_at)
       VALUES ($1, $2, 'guest', 'paid', 'client', 1, 10, 10, now())`,
      [orderId, `manual-pool-${orderId}@test.local`],
    );
    await seedClient.query(
      `INSERT INTO order_items
         (id, order_id, variant_id, product_title, variant_name, fulfillment_type,
          quantity, list_price, unit_price, line_total, fulfillment_status)
       VALUES ($1, $2, $3, 'Pool', 'Código', 'own_stock', 1, 10, 10, 10, 'awaiting_manual')`,
      [orderItemId, orderId, variantId],
    );
    await seedClient.query(
      `INSERT INTO stock_units
         (id, variant_id, payload_enc, content_hash, status, order_item_id, reserved_until)
       VALUES ($1, $2, $3, $4, 'reserved', $5, now() + interval '10 minutes')`,
      [
        unitId,
        variantId,
        sealContent({ code: "CONCURRENT-CODE" }),
        randomBytes(32),
        orderItemId,
      ],
    );
    await seedClient.query("COMMIT");
  } catch (error) {
    await seedClient.query("ROLLBACK");
    throw error;
  } finally {
    seedClient.release();
  }

  const attempt = async (actorUserId: string) => {
    const client = await p.connect();
    try {
      await client.query("BEGIN");
      const result = await deliverManualPool(client, {
        itemId: orderItemId,
        unitIds: [unitId],
        actorUserId,
        ip: null,
      });
      await client.query("COMMIT");
      return { result, error: null };
    } catch (error) {
      await client.query("ROLLBACK");
      return { result: null, error };
    } finally {
      client.release();
    }
  };

  try {
    const outcomes = await Promise.all([attempt(adminId), attempt(adminId)]);
    assert.equal(outcomes.filter((outcome) => outcome.result !== null).length, 1);
    assert.equal(outcomes.filter((outcome) => outcome.error !== null).length, 1);
    const loser = outcomes.find((outcome) => outcome.error !== null);
    assert.ok(loser?.error);
    assert.ok(isCode("DELIVERY_ALREADY_DONE")(loser.error));

    const deliveryCount = await p.query<{ count: string }>(
      `SELECT count(*)::text AS count FROM deliveries WHERE order_item_id = $1`,
      [orderItemId],
    );
    const finalUnit = await p.query<{ status: string }>(
      `SELECT status FROM stock_units WHERE id = $1`,
      [unitId],
    );
    const finalItem = await p.query<{ fulfillment_status: string }>(
      `SELECT fulfillment_status FROM order_items WHERE id = $1`,
      [orderItemId],
    );
    assert.equal(deliveryCount.rows[0].count, "1");
    assert.equal(finalUnit.rows[0].status, "delivered");
    assert.equal(finalItem.rows[0].fulfillment_status, "delivered");
  } finally {
    await p.query(
      `DELETE FROM messages
       WHERE conversation_id IN (
         SELECT id FROM conversations WHERE order_item_id = $1
       )`,
      [orderItemId],
    );
    await p.query(`DELETE FROM conversations WHERE order_item_id = $1`, [orderItemId]);
    await p.query(`DELETE FROM deliveries WHERE order_item_id = $1`, [orderItemId]);
    await p.query(`DELETE FROM stock_units WHERE order_item_id = $1`, [orderItemId]);
    await p.query(`DELETE FROM order_items WHERE id = $1`, [orderItemId]);
    await p.query(`DELETE FROM orders WHERE id = $1`, [orderId]);
    await p.query(`DELETE FROM product_variants WHERE id = $1`, [variantId]);
    await p.query(`DELETE FROM products WHERE id = $1`, [productId]);
  }
});

test("entrega manual: ítem no manual y campos inválidos se rechazan", { skip: !hasDb }, async () => {
  const p = await pool();
  await withTestTransaction(p, async (c) => {
    const user = await seedUser(c);
    const admin = await seedUser(c, "admin");
    const orderId = await seedOrder(c, { userId: user });
    const variantId = await seedVariant(c, "own_stock");
    const itemId = await seedItem(c, {
      orderId,
      variantId,
      type: "own_stock",
      status: "awaiting_manual",
    });

    await assert.rejects(
      deliverManual(c, {
        itemId,
        actorUserId: admin,
        fields: [{ label: "a", value: "b" }],
        ip: null,
      }),
      isCode("DELIVERY_ITEM_NOT_MANUAL"),
    );
  });
});

test("retry: allowlist → pending + job + audit; permanente ⇒ 409", { skip: !hasDb }, async () => {
  const p = await pool();
  await withTestTransaction(p, async (c) => {
    const user = await seedUser(c);
    const admin = await seedUser(c, "admin");
    const orderId = await seedOrder(c, { userId: user });
    const variantId = await seedVariant(c, "own_stock");
    const retryable = await seedItem(c, {
      orderId,
      variantId,
      type: "own_stock",
      status: "failed",
      failureReason: "OWN_STOCK_PAYLOAD_INVALID",
    });

    const out = await retryFailedItem(c, {
      itemId: retryable,
      actorUserId: admin,
      ip: null,
      now: new Date("2026-01-01T00:00:00Z"),
    });
    assert.equal(out.enqueued, true);

    const item = await c.query<{ fulfillment_status: string; failure_reason: string | null }>(
      `SELECT fulfillment_status, failure_reason FROM order_items WHERE id = $1`,
      [retryable],
    );
    assert.equal(item.rows[0].fulfillment_status, "pending");
    assert.equal(item.rows[0].failure_reason, null);

    const jobs = await c.query<{ status: string; dedup_key: string }>(
      `SELECT status, dedup_key FROM jobs WHERE dedup_key = $1`,
      [`order.release:${orderId}`],
    );
    assert.equal(jobs.rows.length, 1);
    assert.equal(jobs.rows[0].status, "pending");
    assert.equal(jobs.rows[0].dedup_key, `order.release:${orderId}`);

    const audit = await c.query(
      `SELECT 1 FROM audit_log WHERE action = 'delivery.retry' AND entity_id = $1`,
      [retryable],
    );
    assert.equal(audit.rows.length, 1);

    const permanent = await seedItem(c, {
      orderId,
      variantId,
      type: "own_stock",
      status: "failed",
      failureReason: "PROVIDER_VARIANT_MISSING",
    });
    await assert.rejects(
      retryFailedItem(c, { itemId: permanent, actorUserId: admin, ip: null }),
      isCode("DELIVERY_RETRY_NOT_ALLOWED"),
    );

    // Segundo retry del mismo ítem (ya pending) → 409 y no duplica job.
    await assert.rejects(
      retryFailedItem(c, { itemId: retryable, actorUserId: admin, ip: null }),
      isCode("DELIVERY_RETRY_NOT_ALLOWED"),
    );
  });
});

test("release stock: reserved→void con motivo; delivered/no own_stock ⇒ 409", { skip: !hasDb }, async () => {
  const p = await pool();
  await withTestTransaction(p, async (c) => {
    const user = await seedUser(c);
    const admin = await seedUser(c, "admin");
    const orderId = await seedOrder(c, { userId: user });
    const variantId = await seedVariant(c, "own_stock");
    const itemId = await seedItem(c, {
      orderId,
      variantId,
      type: "own_stock",
      status: "failed",
      failureReason: "OWN_STOCK_UNIT_COUNT_MISMATCH",
    });
    await seedUnit(c, { variantId, orderItemId: itemId, payload: { a: 1 } });

    const out = await releaseFailedItemStock(c, {
      itemId,
      reason: "no reintentar",
      actorUserId: admin,
      ip: null,
    });
    assert.equal(out.units, 1);
    const unit = await c.query<{ status: string; order_item_id: string | null; void_reason: string }>(
      `SELECT status, order_item_id, void_reason FROM stock_units WHERE variant_id = $1`,
      [variantId],
    );
    assert.equal(unit.rows[0].status, "void");
    assert.equal(unit.rows[0].order_item_id, null);
    assert.equal(unit.rows[0].void_reason, "no reintentar");

    await assert.rejects(
      releaseFailedItemStock(c, {
        itemId,
        reason: "otra vez",
        actorUserId: admin,
        ip: null,
      }),
      isCode("STOCK_UNITS_RELEASE_NOT_ALLOWED"),
    );
  });
});

test("vista cliente: token revela filas aplanadas; admin no; sin failure_reason", { skip: !hasDb }, async () => {
  const p = await pool();
  await withTestTransaction(p, async (c) => {
    const guestEmail = "guest@test.local";
    const token = generateOpaqueToken();
    const orderId = await seedOrder(c, {
      guestEmail,
      accessTokenHash: token.hash,
    });
    const variantId = await seedVariant(c, "own_stock");
    const itemId = await seedItem(c, {
      orderId,
      variantId,
      type: "own_stock",
      status: "delivered",
      failureReason: "OWN_STOCK_PAYLOAD_INVALID",
    });
    await c.query(
      `INSERT INTO deliveries (order_item_id, source, status, content_enc, delivered_at)
       VALUES ($1, 'own_stock', 'delivered', $2, now())`,
      [itemId, sealContent({ v: 1, kind: "manual", fields: [{ label: "Usuario", value: "abc" }] })],
    );

    const view = await getOrderDeliveryView({ token: token.plaintext }, c);
    assert.equal(view.status, "paid");
    assert.equal(view.items.length, 1);
    assert.deepEqual(view.items[0].content, [{ label: "Usuario", value: "abc" }]);
    assert.equal(JSON.stringify(view).includes("OWN_STOCK_PAYLOAD_INVALID"), false);
    assert.equal(JSON.stringify(view).includes("failure_reason"), false);
    assert.equal(JSON.stringify(view).includes("guest@test.local"), false);

    await assert.rejects(
      getOrderDeliveryView({ token: "invalido" }, c),
      isCode("ORDER_ACCESS_DENIED"),
    );
  });
});

test("purge_refund_guest_contact: 30 días, estados terminales y fila intacta", { skip: !hasDb }, async () => {
  const p = await pool();
  await withTestTransaction(p, async (c) => {
    const admin = await seedUser(c, "admin");
    const orderId = await seedOrder(c, { userId: admin });
    const paymentId = randomUUID();
    await c.query(
      `INSERT INTO payments
         (id, order_id, method_code, status, currency, amount_expected, amount_bob)
       VALUES ($1, $2, 'binance_pay', 'created', 'USDT', 1, 1)`,
      [paymentId, orderId],
    );
    // 0013: todo refund nuevo exige ítem (AC-R-22).
    const itemId = await seedItem(c, {
      orderId,
      variantId: await seedVariant(c, "own_stock"),
      type: "own_stock",
    });

    async function seedRefund(input: {
      status: "requested" | "done" | "rejected";
      daysAgo: number;
      whatsapp: string | null;
    }): Promise<string> {
      const id = randomUUID();
      await c.query(
        `INSERT INTO refunds
           (id, order_id, payment_id, order_item_id, amount_bob, destination,
            status, reason, guest_whatsapp, processed_by, processed_at)
         VALUES ($1, $2, $3, $4, 10, 'original_method', $5, 'motivo',
                 $6, $7, CASE WHEN $8::int IS NULL THEN NULL
                              ELSE now() - ($8::int * interval '1 day') END)`,
        [
          id,
          orderId,
          paymentId,
          itemId,
          input.status,
          input.whatsapp,
          input.status === "requested" ? null : admin,
          input.status === "requested" ? null : input.daysAgo,
        ],
      );
      return id;
    }

    const purged = await seedRefund({
      status: "done",
      daysAgo: 31,
      whatsapp: "+59171234567",
    });
    const recent = await seedRefund({
      status: "rejected",
      daysAgo: 29,
      whatsapp: "+59171234567",
    });
    const requested = await seedRefund({
      status: "requested",
      daysAgo: 31,
      whatsapp: "+59171234567",
    });
    const noWhatsapp = await seedRefund({
      status: "done",
      daysAgo: 31,
      whatsapp: null,
    });

    const result = await c.query<{ n: number }>(
      `SELECT purge_refund_guest_contact() AS n`,
    );
    assert.equal(result.rows[0].n, 1);

    const rows = await c.query<{
      id: string;
      guest_whatsapp: string | null;
      reason: string;
    }>(
      `SELECT id, guest_whatsapp, reason FROM refunds
       WHERE id = ANY($1::uuid[])`,
      [[purged, recent, requested, noWhatsapp]],
    );
    const byId = new Map(rows.rows.map((row) => [row.id, row]));
    assert.equal(byId.get(purged)?.guest_whatsapp, null);
    assert.equal(byId.get(purged)?.reason, "motivo");
    assert.equal(byId.get(recent)?.guest_whatsapp, "+59171234567");
    assert.equal(byId.get(requested)?.guest_whatsapp, "+59171234567");
    assert.equal(byId.get(noWhatsapp)?.guest_whatsapp, null);
  });
});

test("cola admin: awaiting_manual, retry allowlist y liberar solo own_stock", { skip: !hasDb }, async () => {
  const p = await pool();
  await withTestTransaction(p, async (c) => {
    const userId = await seedUser(c);
    const orderId = await seedOrder(c, { userId });

    const manualVariant = await seedVariant(c, "manual_chat");
    const manualItem = await seedItem(c, {
      orderId,
      variantId: manualVariant,
      type: "manual_chat",
      status: "awaiting_manual",
    });

    const ownVariant = await seedVariant(c, "own_stock", "vemper", "account_pool");
    const poolItem = await seedItem(c, {
      orderId,
      variantId: ownVariant,
      type: "own_stock",
      status: "awaiting_manual",
    });

    const providerVariant = await seedVariant(c, "provider_code");
    const permanent = await seedItem(c, {
      orderId,
      variantId: providerVariant,
      type: "provider_code",
      status: "failed",
      failureReason: "PROVIDER_VARIANT_MISSING",
    });

    const rows = await listAdminDeliveryQueue(c);
    const byId = new Map(rows.map((row) => [row.id, row]));

    assert.equal(byId.get(manualItem)?.fulfillmentStatus, "awaiting_manual");
    assert.equal(byId.get(manualItem)?.deliveryType, "manual");

    assert.equal(byId.get(poolItem)?.deliveryType, "pool");
    assert.equal(byId.get(poolItem)?.manualFulfillmentType, "account_pool");
    assert.equal(byId.get(poolItem)?.canRetry, false);
    assert.equal(byId.get(poolItem)?.canRelease, false);

    assert.equal(byId.get(permanent)?.canRetry, false);
    assert.equal(byId.get(permanent)?.canRelease, false);
    assert.equal(JSON.stringify(rows).includes("failure_reason"), false);
    assert.equal(JSON.stringify(rows).includes("OWN_STOCK_PAYLOAD_INVALID"), false);
  });
});

test("provider result: completeProviderDelivery idempotente (una sola delivery)", { skip: !hasDb }, async () => {
  const p = await pool();
  await withTestTransaction(p, async (c) => {
    const userId = await seedUser(c);
    const orderId = await seedOrder(c, { userId });
    const variantId = await seedVariant(c, "provider_code");
    const itemId = await seedItem(c, {
      orderId,
      variantId,
      type: "provider_code",
      status: "processing",
    });
    const providerOrderId = randomUUID();
    await c.query(
      `INSERT INTO provider_orders
         (id, order_item_id, provider, attempt_no, idempotency_key, status)
       VALUES ($1, $2, 'vemper', 1, $3, 'processing')`,
      [providerOrderId, itemId, `${itemId}-1`],
    );

    const first = await completeProviderDelivery(c, {
      providerOrderId,
      content: { v: 1, kind: "manual", fields: [{ label: "Código", value: "XYZ" }] },
      externalOrderId: "SV-1",
      costTotalUsd: "1",
    });
    assert.equal(first.kind, "delivered");

    const second = await completeProviderDelivery(c, {
      providerOrderId,
      content: { v: 1, kind: "manual", fields: [{ label: "Código", value: "XYZ" }] },
      externalOrderId: "SV-1",
      costTotalUsd: "1",
    });
    assert.equal(second.kind, "noop");
    assert.equal(second.deliveryId, first.deliveryId);

    const count = await c.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM deliveries WHERE order_item_id = $1`,
      [itemId],
    );
    assert.equal(count.rows[0].n, 1);
    const item = await c.query<{ fulfillment_status: string }>(
      `SELECT fulfillment_status FROM order_items WHERE id = $1`,
      [itemId],
    );
    assert.equal(item.rows[0].fulfillment_status, "delivered");
  });
});

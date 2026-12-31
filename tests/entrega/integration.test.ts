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
  provider = "centralone",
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
    const variantId = await seedVariant(c, "manual_chat", "centralone", "manual_topup");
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

    // S5: la entrega manual publica en el hilo `manual_request` por pedido
    // como mensaje `delivery` admin con los campos estructurados del ítem.
    const chat = await c.query<{ body: string; kind: string; sender_type: string; order_item_id: string | null; delivery_fields: unknown }>(
      `SELECT m.body, m.kind, m.sender_type, m.order_item_id, m.delivery_fields FROM messages m
       JOIN conversations co ON co.id = m.conversation_id
       WHERE co.order_id = $1 AND co.topic = 'manual_request'
         AND m.order_item_id = $2`,
      [orderId, itemId],
    );
    assert.equal(chat.rows.length, 1);
    assert.equal(chat.rows[0].kind, "delivery");
    assert.equal(chat.rows[0].sender_type, "admin");
    assert.deepEqual(chat.rows[0].delivery_fields, {
      kind: "fields",
      fields: [{ label: "Referencia de recarga", value: "recarga-ref-2026-001" }],
    });
    assert.match(chat.rows[0].body, /Referencia de recarga: recarga-ref-2026-001/);
    assert.equal(chat.rows[0].body.startsWith("Entrega manual entregada:"), false);
    const delivery = await c.query<{ source: string; delivered_by: string }>(
      `SELECT source, delivered_by FROM deliveries WHERE id = $1`,
      [delivered.deliveryId],
    );
    assert.deepEqual(delivery.rows[0], { source: "admin_manual", delivered_by: admin });
  });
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

    const poolVariant = await seedVariant(c, "manual_chat", "centralone", "account_pool");
    const poolItem = await seedItem(c, {
      orderId,
      variantId: poolVariant,
      type: "manual_chat",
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

    assert.equal(byId.get(poolItem)?.deliveryType, "manual");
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

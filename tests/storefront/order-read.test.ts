/**
 * U6/T20 — lectura de pedido por token (AC-SF-15, AC-SF-17).
 * El pago sale de `payments` con allowlist; los ítems, del puerto real de Entrega.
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
} from "../../scripts/pg-test-harness.mjs";
import { ORDER_NOT_FOUND } from "../../src/lib/errors/codes.ts";
import { BusinessError } from "../../src/lib/errors/problem.ts";
import {
  readLastPayment,
  readOrderHeader,
  readOrderState,
} from "../../src/features/checkout/lib/order-read.ts";
import type { Queryable } from "../../src/features/product-detail/lib/price-fx.ts";
import type { OrderDeliveryViewPort } from "../../src/features/entrega/ports/order-delivery-view-port.ts";
import { generateOpaqueToken } from "../../src/lib/tokens/opaque-token.ts";

let sharedPool: Pool | null = null;

async function testPool(): Promise<Pool> {
  if (!isHappyPathAvailable()) throw new Error("playnex_test no disponible");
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

/** Un cliente de la transacción vista como `Queryable` (solo `query`). */
function queryable(client: PoolClient): Queryable {
  return {
    query: ((text: string, params?: unknown[]) =>
      client.query(text, params)) as Queryable["query"],
  };
}

/** Adapter de test del tipo del puerto real: nunca revela contenido (AC-SF-17). */
const deliveryPort: Pick<OrderDeliveryViewPort, "getOrderDeliveryView"> = {
  async getOrderDeliveryView() {
    return {
      publicCode: "PNX-TEST",
      status: "paid",
      items: [
        {
          productTitle: "Producto de prueba",
          variantName: "v1",
          quantity: 1,
          fulfillmentStatus: "delivered",
          deliveredAt: null,
          content: null,
        },
      ],
      support: { email: null, whatsapp: null },
    };
  },
};

async function seedOrder(client: PoolClient): Promise<{ orderId: string; token: string }> {
  const { plaintext, hash } = generateOpaqueToken();
  const result = await client.query<{ id: string }>(
    `INSERT INTO orders (
       user_id, guest_email, buyer_type, access_token_hash, status,
       currency, subtotal, discount_total, total, expires_at, created_ip,
       price_audience, fx_rate_to_bob
     ) VALUES (
       NULL, 'guest@test.local', 'guest', $1, 'pending_payment',
       'BOB', 12.50, 0, 12.50, now() + interval '20 minutes', NULL, 'client', 6.960000
     ) RETURNING id`,
    [hash],
  );
  return { orderId: result.rows[0].id, token: plaintext };
}

async function seedPayment(client: PoolClient, orderId: string): Promise<string> {
  const result = await client.query<{ id: string }>(
    `INSERT INTO payments (
       order_id, method_code, status, currency, amount_expected, amount_bob,
       provider_ref, qr_payload, expires_at
     ) VALUES ($1, 'qr_bob', 'pending', 'BOB', 12.50, 12.50, $2, $3,
       now() + interval '20 minutes')
     RETURNING id`,
    [orderId, `manual-qr:${randomUUID()}`, `QR_BOB|12.50|manual-qr:${randomUUID()}`],
  );
  return result.rows[0].id;
}

test("pago: allowlist exacta y display payload de `payments` (AC-SF-13/17)", async (t) => {
  if (!isHappyPathAvailable()) {
    t.skip("playnex_test no disponible");
    return;
  }
  const pool = await testPool();
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const { orderId } = await seedOrder(client);
    const paymentId = await seedPayment(client, orderId);

    const payment = await readLastPayment(queryable(client), orderId);
    assert.ok(payment);
    assert.deepEqual(Object.keys(payment).sort(), [
      "amountBob",
      "amountExpected",
      "checkoutUrl",
      "currency",
      "displayAmountExpected",
      "displayCurrency",
      "displayPayload",
      "expiresAt",
      "fixedQr",
      "methodCode",
      "noteCode",
      "paymentId",
      "status",
    ]);
    assert.equal(payment.paymentId, paymentId);
    assert.equal(payment.amountExpected, "12.50");
    assert.equal(payment.currency, "BOB");
    assert.ok(payment.displayPayload?.startsWith("QR_BOB|12.50|"));
    assert.equal(payment.fixedQr, null);
    assert.equal(payment.noteCode, null);
  } finally {
    await client.query("ROLLBACK");
    client.release();
  }
});

test("estado completo: orden + pago + ítems del puerto, sin campos internos", async (t) => {
  if (!isHappyPathAvailable()) {
    t.skip("playnex_test no disponible");
    return;
  }
  const pool = await testPool();
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const { orderId, token } = await seedOrder(client);
    await seedPayment(client, orderId);

    const state = await readOrderState({
      db: queryable(client),
      delivery: deliveryPort,
      token,
    });

    assert.deepEqual(Object.keys(state).sort(), ["items", "order", "payment"]);
    assert.deepEqual(Object.keys(state.order).sort(), [
      "currency",
      "displayCurrency",
      "displayTotal",
      "expiresAt",
      "publicCode",
      "status",
      "total",
      "updatedAt",
    ]);
    assert.equal(state.order.currency, "BOB");
    assert.equal(state.order.total, "12.50");
    assert.equal(state.items.length, 1);
    assert.equal(state.items[0].content, null);

    const serialized = JSON.stringify(state);
    for (const forbidden of [
      "orderId",
      "guestEmail",
      "access_token_hash",
      "userId",
      "raw_confirmation",
      "failure_reason",
      "amount_received",
      "rate_to_bob",
      "provider_ref",
    ]) {
      assert.equal(
        serialized.includes(forbidden),
        false,
        `no debe filtrarse ${forbidden}`,
      );
    }
  } finally {
    await client.query("ROLLBACK");
    client.release();
  }
});

test("pago late_confirmed se lee con estado tipado (sin INTERNAL_ERROR)", async (t) => {
  if (!isHappyPathAvailable()) {
    t.skip("playnex_test no disponible");
    return;
  }
  const pool = await testPool();
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const { orderId } = await seedOrder(client);
    await client.query(
      `INSERT INTO payments (
         order_id, method_code, status, currency, amount_expected, amount_bob,
         provider_ref, confirmed_at, amount_received
       ) VALUES ($1, 'qr_bob', 'late_confirmed', 'BOB', 12.50, 12.50, $2, now(), 12.50)`,
      [orderId, `late-qr:${randomUUID()}`],
    );

    const payment = await readLastPayment(queryable(client), orderId);
    assert.ok(payment);
    assert.equal(payment.status, "late_confirmed");
  } finally {
    await client.query("ROLLBACK");
    client.release();
  }
});

test("token desconocido o de otro pedido → ORDER_NOT_FOUND genérico (AC-SF-15)", async (t) => {
  if (!isHappyPathAvailable()) {
    t.skip("playnex_test no disponible");
    return;
  }
  const pool = await testPool();
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await seedOrder(client);

    const foreignToken = generateOpaqueToken().plaintext;
    for (const token of ["", "x".repeat(300), foreignToken]) {
      await assert.rejects(
        () =>
          readOrderState({
            db: queryable(client),
            delivery: deliveryPort,
            token,
          }),
        (error: unknown) =>
          error instanceof BusinessError && error.code === ORDER_NOT_FOUND,
      );
    }
  } finally {
    await client.query("ROLLBACK");
    client.release();
  }
});

test("readOrderState devuelve expired efectivo sin tocar DB", async (t) => {
  if (!isHappyPathAvailable()) {
    t.skip("playnex_test no disponible");
    return;
  }
  const pool = await testPool();
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const { plaintext, hash } = generateOpaqueToken();
    const inserted = await client.query<{ id: string }>(
      `INSERT INTO orders (
         user_id, guest_email, buyer_type, access_token_hash, status,
         currency, subtotal, discount_total, total, expires_at, created_ip,
         price_audience, fx_rate_to_bob
       ) VALUES (
         NULL, 'guest@test.local', 'guest', $1, 'pending_payment',
         'BOB', 12.50, 0, 12.50, now() - interval '1 minute', NULL, 'client', 6.960000
       ) RETURNING id`,
      [hash],
    );
    const orderId = inserted.rows[0].id;
    const state = await readOrderState({
      db: queryable(client),
      delivery: deliveryPort,
      token: plaintext,
    });
    assert.equal(state.order.status, "expired");
    const row = await client.query<{ status: string }>(
      `SELECT status FROM orders WHERE id = $1`,
      [orderId],
    );
    assert.equal(row.rows[0].status, "pending_payment", "la lectura no muta la DB");
  } finally {
    await client.query("ROLLBACK");
    client.release();
  }
});

test("readOrderHeader devuelve expired efectivo", async (t) => {
  if (!isHappyPathAvailable()) {
    t.skip("playnex_test no disponible");
    return;
  }
  const pool = await testPool();
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const { plaintext, hash } = generateOpaqueToken();
    const inserted = await client.query<{ id: string }>(
      `INSERT INTO orders (
         user_id, guest_email, buyer_type, access_token_hash, status,
         currency, subtotal, discount_total, total, expires_at, created_ip,
         price_audience, fx_rate_to_bob
       ) VALUES (
         NULL, 'guest@test.local', 'guest', $1, 'pending_payment',
         'BOB', 12.50, 0, 12.50, now() - interval '1 second', NULL, 'client', 6.960000
       ) RETURNING id`,
      [hash],
    );
    const header = await readOrderHeader(queryable(client), plaintext);
    assert.equal(header.order.status, "expired");
    const row = await client.query<{ status: string }>(
      `SELECT status FROM orders WHERE id = $1`,
      [inserted.rows[0].id],
    );
    assert.equal(row.rows[0].status, "pending_payment");
  } finally {
    await client.query("ROLLBACK");
    client.release();
  }
});

test("sin pagos todavía: `payment` es null, no un objeto inventado", async (t) => {
  if (!isHappyPathAvailable()) {
    t.skip("playnex_test no disponible");
    return;
  }
  const pool = await testPool();
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const { token } = await seedOrder(client);
    const state = await readOrderState({
      db: queryable(client),
      delivery: deliveryPort,
      token,
    });
    assert.equal(state.payment, null);
  } finally {
    await client.query("ROLLBACK");
    client.release();
  }
});

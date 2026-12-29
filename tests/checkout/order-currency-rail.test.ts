/**
 * AC-MR-22 (specs/moneda-region, "Enmiendas post-apply — INTEGRACIÓN 6"): lectura
 * fail-closed — moneda sin NINGÚN riel habilitado ⇒ createOrder rechaza con
 * PAYMENT_METHOD_DISABLED (HTTP 422) antes de cualquier INSERT, sin caer a qr_bob
 * y con cero filas escritas (orders, order_items, payments, stock reservado).
 *
 * El caso feliz (riel habilitado ⇒ el pedido se crea como hoy) y el unit puro del
 * assert viven acá; el selector que no ofrece monedas sin riel ya está cubierto por
 * tests/storefront/effective-currency.test.ts (AC-MR-03b/43).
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
import {
  CURRENCY_METHOD_MISMATCH,
  ERROR_HTTP_STATUS,
  FX_RATE_MISSING,
  PAYMENT_METHOD_DISABLED,
} from "../../src/lib/errors/codes.ts";
import { BusinessError } from "../../src/lib/errors/problem.ts";
import {
  createOrder,
  type CreateOrderDeps,
} from "../../src/features/checkout/lib/create-order.ts";
import {
  loadOrderCurrencyRail,
} from "../../src/features/checkout/lib/order-currency-rail.ts";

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

function savepointPool(c: PoolClient): CreateOrderDeps["pool"] {
  const wrapper = {
    query: (text: string, params?: unknown[]) => {
      if (text === "BEGIN") return c.query("SAVEPOINT checkout_rail");
      if (text === "COMMIT") return c.query("RELEASE SAVEPOINT checkout_rail");
      if (text === "ROLLBACK") return c.query("ROLLBACK TO SAVEPOINT checkout_rail");
      return c.query(text, params);
    },
    release: () => {},
  };
  return {
    connect: async () => wrapper as unknown as PoolClient,
    query: (text: string, params?: unknown[]) => c.query(text, params),
  } as CreateOrderDeps["pool"];
}

/** Deps de la ruta: loader REAL del riel sobre el pool en TX (sin mocks). */
function railDeps(c: PoolClient): CreateOrderDeps {
  const pool = savepointPool(c);
  return {
    pool,
    startPayment: {
      async start() {
        return { ok: true, providerRef: `ref-${randomUUID().slice(0, 8)}` };
      },
    },
    captcha: { async verify() {} },
    currencyRail: { load: (db) => loadOrderCurrencyRail(db) },
  };
}

async function seedProduct(c: PoolClient, listPrice = "25.50"): Promise<string> {
  const slug = `rail-${randomUUID().slice(0, 8)}`;
  const product = await c.query<{ id: string }>(
    `INSERT INTO products (title, slug, status, description)
     VALUES ($1, $2, 'active', 't') RETURNING id`,
    [`P-${slug}`, slug],
  );
  const variant = await c.query<{ id: string }>(
    `INSERT INTO product_variants (
       product_id, name, fulfillment_type, price_mode, list_price, is_enabled,
       price_client_bob_mode, price_client_bob_amount,
       price_client_usd_mode, price_client_usd_amount, price_base_usd) VALUES (
       $1, 'v1', 'manual_chat', 'fixed', $2::numeric, true,
       'manual', $2::numeric, 'manual', $2::numeric, $2::numeric) RETURNING id`,
    [product.rows[0].id, listPrice],
  );
  return variant.rows[0].id;
}

async function enableMethod(c: PoolClient, code: string): Promise<void> {
  await c.query(`UPDATE payment_methods SET is_enabled = true WHERE code = $1`, [code]);
}

type RailCounts = {
  orders: number;
  items: number;
  payments: number;
  reserved: number;
};

async function railCounts(c: PoolClient, variantId: string): Promise<RailCounts> {
  const orders = await c.query<{ n: number }>(`SELECT count(*)::int AS n FROM orders`);
  const items = await c.query<{ n: number }>(
    `SELECT count(*)::int AS n FROM order_items WHERE variant_id = $1`,
    [variantId],
  );
  const payments = await c.query<{ n: number }>(`SELECT count(*)::int AS n FROM payments`);
  const reserved = await c.query<{ n: number }>(
    `SELECT count(*)::int AS n FROM stock_units
     WHERE variant_id = $1 AND status = 'reserved' AND order_item_id IS NOT NULL`,
    [variantId],
  );
  return {
    orders: orders.rows[0].n,
    items: items.rows[0].n,
    payments: payments.rows[0].n,
    reserved: reserved.rows[0].n,
  };
}

test("S3: input BOB con qr_bob → 422 CURRENCY_METHOD_MISMATCH y cero filas (pedidos nuevos son USD)", async (t) => {
  if (!isHappyPathAvailable()) {
    t.skip("playnex_test no disponible");
    return;
  }
  await withTestTransaction(await testPool(), async (c) => {
    // Sin seedRate: el riel precede a FX — si FX corrió primero, el error sería FX_RATE_MISSING.
    await c.query(`UPDATE payment_methods SET is_enabled = false`);
    const variantId = await seedProduct(c);

    const before = await railCounts(c, variantId);
    await assert.rejects(
      () =>
        createOrder(
          {
            lines: [{ variantId, quantity: 1 }],
            currency: "BOB",
            methodCode: "qr_bob",
            guestEmail: "rail@test.local",
            idempotencyKey: `rail-bob-${randomUUID()}`,
            session: null,
            correlationId: randomUUID(),
          },
          railDeps(c),
        ),
      (e: unknown) =>
        e instanceof BusinessError && e.code === CURRENCY_METHOD_MISMATCH,
    );

    const after = await railCounts(c, variantId);
    assert.deepEqual(after, before, "cero filas escritas (antes == después)");
    assert.equal(ERROR_HTTP_STATUS[CURRENCY_METHOD_MISMATCH], 422);
  });
});

test("AC-MR-22: USD sin binance_pay ni wallet habilitados → 422 PAYMENT_METHOD_DISABLED y cero filas", async (t) => {
  if (!isHappyPathAvailable()) {
    t.skip("playnex_test no disponible");
    return;
  }
  await withTestTransaction(await testPool(), async (c) => {
    await c.query(`UPDATE payment_methods SET is_enabled = false`);
    const variantId = await seedProduct(c);

    const before = await railCounts(c, variantId);
    await assert.rejects(
      () =>
        createOrder(
          {
            lines: [{ variantId, quantity: 1 }],
            currency: "USD",
            methodCode: "binance_pay",
            guestEmail: "rail-usd@test.local",
            idempotencyKey: `rail-usd-${randomUUID()}`,
            session: null,
            correlationId: randomUUID(),
          },
          railDeps(c),
        ),
      (e: unknown) =>
        e instanceof BusinessError && e.code === PAYMENT_METHOD_DISABLED,
    );
    const after = await railCounts(c, variantId);
    assert.deepEqual(after, before);
  });
});

test("AC-MR-22/T4: USD con wallet habilitada (sin binance_pay) → riel USD habilitado", async (t) => {
  if (!isHappyPathAvailable()) {
    t.skip("playnex_test no disponible");
    return;
  }
  await withTestTransaction(await testPool(), async (c) => {
    await c.query(`UPDATE payment_methods SET is_enabled = false`);
    await enableMethod(c, "wallet");

    const rail = await loadOrderCurrencyRail(c);
    assert.equal(rail.USD, true);
    assert.equal(rail.BOB, true);
  });
});

test("S3: input BOB con riel USD habilitado → el pedido se crea en USD (base única)", async (t) => {
  if (!isHappyPathAvailable()) {
    t.skip("playnex_test no disponible");
    return;
  }
  await withTestTransaction(await testPool(), async (c) => {
    await c.query(
      `INSERT INTO exchange_rates (base_currency, quote_currency, rate, note)
       VALUES ('USD', 'BOB', '6.960000'::numeric, 'rail-test')`,
    );
    await enableMethod(c, "binance_pay");
    const variantId = await seedProduct(c);

    const result = await createOrder(
      {
        lines: [{ variantId, quantity: 1 }],
        currency: "BOB",
        methodCode: "binance_pay",
        guestEmail: "rail-ok@test.local",
        idempotencyKey: `rail-ok-${randomUUID()}`,
        session: null,
        correlationId: randomUUID(),
      },
      railDeps(c),
    );
    assert.equal(result.status, "pending_payment");
    assert.equal(result.currency, "USD");
    assert.equal(result.total, "25.50");
    const order = await c.query<{ status: string; total: string }>(
      `SELECT status, total::text AS total FROM orders WHERE id = $1`,
      [result.orderId],
    );
    assert.equal(order.rows[0].status, "pending_payment");
    assert.equal(order.rows[0].total, "25.50");
  });
});

test("AC-MR-22: riel USD apagado bloquea antes de FX (orden de guardas)", async (t) => {
  if (!isHappyPathAvailable()) {
    t.skip("playnex_test no disponible");
    return;
  }
  await withTestTransaction(await testPool(), async (c) => {
    await c.query(`UPDATE payment_methods SET is_enabled = false`);
    const variantId = await seedProduct(c);
    await assert.rejects(
      () =>
        createOrder(
          {
            lines: [{ variantId, quantity: 1 }],
            currency: "USD",
            methodCode: "binance_pay",
            guestEmail: "rail-order@test.local",
            idempotencyKey: `rail-order-${randomUUID()}`,
            session: null,
            correlationId: randomUUID(),
          },
          railDeps(c),
        ),
      (e: unknown) => {
        if (!(e instanceof BusinessError)) return false;
        // El código es PAYMENT_METHOD_DISABLED, no FX_RATE_MISSING (riel precede a tasa).
        assert.equal(e.code, PAYMENT_METHOD_DISABLED);
        assert.notEqual(e.code, FX_RATE_MISSING);
        return true;
      },
    );
  });
});

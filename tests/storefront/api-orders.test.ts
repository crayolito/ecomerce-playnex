/**
 * U4 — borde de dinero: contrato del pedido, idempotencia concurrente y
 * mass assignment (AC-SF-03/07/08/09/10). El Route Handler es delgado: se prueba
 * lo que se puede sin el runtime de Next (validación 422/429) y el resto por use case.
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
import { POST } from "../../src/app/api/orders/route.ts";
import {
  CAPTCHA_FAILED,
  RATE_LIMITED,
  VALIDATION_FAILED,
} from "../../src/lib/errors/codes.ts";
import { BusinessError } from "../../src/lib/errors/problem.ts";
import { createOrderRequestSchema } from "../../src/features/checkout/lib/contract.ts";
import { createOrder } from "../../src/features/checkout/lib/create-order.ts";
import { loadOrderCurrencyRail } from "../../src/features/checkout/lib/order-currency-rail.ts";
import {
  assertRateLimit,
  CHECKOUT_RL,
  __resetCheckoutRateLimits,
} from "../../src/features/checkout/lib/rate-limit.ts";
import type { CaptchaPort, StartPaymentPort } from "../../src/features/checkout/lib/ports.ts";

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

function savepointPool(c: PoolClient): { connect: () => Promise<PoolClient>; query: PoolClient["query"] } {
  const wrapper = {
    query: (text: string, params?: unknown[]) => {
      if (text === "BEGIN") return c.query("SAVEPOINT api_orders");
      if (text === "COMMIT") return c.query("RELEASE SAVEPOINT api_orders");
      if (text === "ROLLBACK") return c.query("ROLLBACK TO SAVEPOINT api_orders");
      return c.query(text, params);
    },
    release: () => {},
  };
  return {
    connect: async () => wrapper as unknown as PoolClient,
    query: ((text: string, params?: unknown[]) => c.query(text, params)) as PoolClient["query"],
  };
}

const okStartPayment: StartPaymentPort = {
  async start() {
    return { ok: true, providerRef: null };
  },
};
const acceptedCaptcha: CaptchaPort = { async verify() {} };

async function seedRate(c: PoolClient, rate = "6.960000"): Promise<void> {
  await c.query(
    `INSERT INTO exchange_rates (base_currency, quote_currency, rate, note)
     VALUES ('USD', 'BOB', $1::numeric, 'api-orders-test')`,
    [rate],
  );
}

/** AC-MR-22: habilita el riel USD (BD de test nace con is_enabled=false). */
async function seedRails(c: PoolClient): Promise<void> {
  await c.query(`UPDATE payment_methods SET is_enabled = false`);
  await c.query(`UPDATE payment_methods SET is_enabled = true WHERE code = 'binance_pay'`);
}

async function seedVariant(c: PoolClient, listPrice = "10.00"): Promise<string> {
  const slug = `api-${randomUUID().slice(0, 8)}`;
  const product = await c.query<{ id: string }>(
    `INSERT INTO products (title, slug, status, description)
     VALUES ($1, $2, 'active', 't') RETURNING id`,
    [`P-${slug}`, slug],
  );
  const variant = await c.query<{ id: string }>(
    `INSERT INTO product_variants (
       product_id, name, fulfillment_type, price_mode, list_price, is_enabled,
       price_client_usd_mode, price_client_usd_amount, price_base_usd) VALUES ($1, 'v1', 'manual_chat', 'fixed', $2::numeric, true, 'manual', $2::numeric, $2::numeric)
     RETURNING id`,
    [product.rows[0].id, listPrice],
  );
  return variant.rows[0].id;
}

const baseCreate = {
  currency: "USD",
  methodCode: "binance_pay",
  guestEmail: "buyer@test.local",
  captchaToken: "ok",
  session: null,
};

test("contrato: los campos extra se descartan, no se rechazan (AC-SF-03)", () => {
  const parsed = createOrderRequestSchema.safeParse({
    lines: [
      {
        variantId: randomUUID(),
        quantity: 1,
        inputData: { email: "a@b.com" },
        unitPrice: "0.01",
      },
    ],
    currency: "BOB",
    methodCode: "qr_bob",
    total: "0.01",
    clientQuotedTotal: "0.01",
    priceAudience: "reseller",
    role: "admin",
    userId: randomUUID(),
  });
  assert.equal(parsed.success, true);
  if (!parsed.success) return;
  assert.deepEqual(Object.keys(parsed.data).sort(), [
    "currency",
    "lines",
    "methodCode",
  ]);
  assert.equal("total" in parsed.data, false);
  assert.equal("clientQuotedTotal" in parsed.data, false);
  assert.equal("role" in parsed.data, false);
});

test("route: sin Idempotency-Key → 422 VALIDATION_FAILED y no-store (AC-SF-07)", async () => {
  __resetCheckoutRateLimits();
  const request = new Request("http://localhost/api/orders", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      lines: [{ variantId: randomUUID(), quantity: 1 }],
      currency: "BOB",
      methodCode: "binance_pay",
      guestEmail: "buyer@test.local",
    }),
  });
  const response = await POST(request);
  assert.equal(response.status, 422);
  assert.equal(response.headers.get("cache-control"), "no-store");
  const body = await response.json();
  assert.equal(body.code, VALIDATION_FAILED);
});

test("route: JSON roto y body inválido → 422 (no 500)", async () => {
  __resetCheckoutRateLimits();
  const broken = await POST(
    new Request("http://localhost/api/orders", {
      method: "POST",
      headers: { "content-type": "application/json", "Idempotency-Key": "k" },
      body: "{",
    }),
  );
  assert.equal(broken.status, 422);

  const invalid = await POST(
    new Request("http://localhost/api/orders", {
      method: "POST",
      headers: { "content-type": "application/json", "Idempotency-Key": "k" },
      body: JSON.stringify({ lines: [], currency: "EUR", methodCode: "paypal" }),
    }),
  );
  assert.equal(invalid.status, 422);
});

test("rate limit: create 10/10min y quote 30/min por IP (AC-SF-10)", () => {
  __resetCheckoutRateLimits();
  const now = 1_000_000;
  for (let i = 0; i < 10; i += 1) {
    assertRateLimit(CHECKOUT_RL.createIp("198.51.100.9"), now);
  }
  assert.throws(
    () => assertRateLimit(CHECKOUT_RL.createIp("198.51.100.9"), now),
    (error: unknown) => {
      if (!(error instanceof BusinessError) || error.code !== RATE_LIMITED) return false;
      const retryAfter = (error as BusinessError & { retryAfterSec?: number }).retryAfterSec;
      return typeof retryAfter === "number" && retryAfter > 0;
    },
  );
  // Otra IP no comparte ventana.
  assertRateLimit(CHECKOUT_RL.createIp("203.0.113.10"), now);

  __resetCheckoutRateLimits();
  for (let i = 0; i < 30; i += 1) {
    assertRateLimit(CHECKOUT_RL.quoteIp("198.51.100.9"), now);
  }
  assert.throws(
    () => assertRateLimit(CHECKOUT_RL.quoteIp("198.51.100.9"), now),
    (error: unknown) => error instanceof BusinessError && error.code === RATE_LIMITED,
  );
});

test("total manipulado por el cliente no se persiste (AC-SF-03)", async (t) => {
  if (!isHappyPathAvailable()) {
    t.skip("playnex_test no disponible");
    return;
  }
  await withTestTransaction(await testPool(), async (c) => {
    await seedRate(c);
    await seedRails(c);
    const variantId = await seedVariant(c, "10.00");

    const result = await createOrder(
      {
        ...baseCreate,
        lines: [{ variantId, quantity: 2 }],
        idempotencyKey: `mass-${randomUUID()}`,
        correlationId: randomUUID(),
        clientQuotedTotal: "1.00",
        clientQuotedPrices: [{ variantId, unitPrice: "0.01" }],
      },
      {
        pool: savepointPool(c),
        startPayment: okStartPayment,
        captcha: acceptedCaptcha,
        currencyRail: { load: loadOrderCurrencyRail },
      },
    );

    assert.equal(result.total, "20.00");
    const row = await c.query<{ total: string }>(
      `SELECT total::text AS total FROM orders WHERE id = $1`,
      [result.orderId],
    );
    assert.equal(row.rows[0].total, "20.00");
  });
});

test("captcha rechazado: CAPTCHA_FAILED y cero filas (AC-SF-09)", async (t) => {
  if (!isHappyPathAvailable()) {
    t.skip("playnex_test no disponible");
    return;
  }
  await withTestTransaction(await testPool(), async (c) => {
    await seedRate(c);
    await seedRails(c);
    const variantId = await seedVariant(c);
    const rejectingCaptcha: CaptchaPort = {
      async verify() {
        throw new BusinessError(CAPTCHA_FAILED);
      },
    };

    await assert.rejects(
      () =>
        createOrder(
          {
            ...baseCreate,
            captchaToken: "invalid",
            lines: [{ variantId, quantity: 1 }],
            idempotencyKey: `cap-${randomUUID()}`,
            correlationId: randomUUID(),
          },
          {
            pool: savepointPool(c),
            startPayment: okStartPayment,
            captcha: rejectingCaptcha,
            currencyRail: { load: loadOrderCurrencyRail },
          },
        ),
      (error: unknown) => error instanceof BusinessError && error.code === CAPTCHA_FAILED,
    );

    const items = await c.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM order_items WHERE variant_id = $1`,
      [variantId],
    );
    assert.equal(items.rows[0].n, 0);
  });
});

test("5 requests concurrentes con el mismo key → 1 orden (AC-SF-08)", async (t) => {
  if (!isHappyPathAvailable()) {
    t.skip("playnex_test no disponible");
    return;
  }
  const pool = await testPool();
  const setup = await pool.connect();
  let variantId = "";
  try {
    await setup.query("BEGIN");
    await seedRate(setup);
    await seedRails(setup);
    variantId = await seedVariant(setup);
    await setup.query("COMMIT");
  } catch (error) {
    try {
      await setup.query("ROLLBACK");
    } catch {
      /* noop */
    }
    setup.release();
    throw error;
  }
  setup.release();

  const key = `conc-${randomUUID()}`;
  const orderIds: string[] = [];
  try {
    const attempts = Array.from({ length: 5 }, () =>
      createOrder(
        {
          ...baseCreate,
          lines: [{ variantId, quantity: 1 }],
          idempotencyKey: key,
          correlationId: randomUUID(),
        },
        { pool, startPayment: okStartPayment, captcha: acceptedCaptcha, currencyRail: { load: loadOrderCurrencyRail } },
      ),
    );
    const settled = await Promise.all(attempts);
    for (const result of settled) orderIds.push(result.orderId);
    assert.equal(new Set(orderIds).size, 1, "mismo key ⇒ misma orden");

    const count = await pool.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM orders WHERE id = $1`,
      [orderIds[0]],
    );
    assert.equal(count.rows[0].n, 1);
  } finally {
    const cleaner = await pool.connect();
    try {
      await cleaner.query(`DELETE FROM jobs WHERE dedup_key = ANY($1::text[])`, [
        orderIds.map((id) => `order.expire:${id}`),
      ]);
      await cleaner.query(`DELETE FROM order_items WHERE order_id = ANY($1::uuid[])`, [
        [...new Set(orderIds)],
      ]);
      await cleaner.query(`DELETE FROM orders WHERE id = ANY($1::uuid[])`, [
        [...new Set(orderIds)],
      ]);
      await cleaner.query(
        `DELETE FROM idempotency_keys WHERE scope = 'checkout.create_order' AND key = $1`,
        [key],
      );
    } finally {
      cleaner.release();
    }
  }
});

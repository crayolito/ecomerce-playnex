/**
 * U3 — quote de solo lectura (AC-SF-05, AC-SF-06): total del servidor, cero escrituras.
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
import { FX_RATE_MISSING } from "../../src/lib/errors/codes.ts";
import { BusinessError } from "../../src/lib/errors/problem.ts";
import { quoteOrder } from "../../src/features/checkout/lib/quote-order.ts";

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

function queryable(c: PoolClient): { query: PoolClient["query"] } {
  return {
    query: ((text: string, params?: unknown[]) => c.query(text, params)) as PoolClient["query"],
  };
}

async function seedRate(c: PoolClient, rate = "6.960000"): Promise<void> {
  await c.query(
    `INSERT INTO exchange_rates (base_currency, quote_currency, rate, note)
     VALUES ('USD', 'BOB', $1::numeric, 'quote-test')`,
    [rate],
  );
}

async function seedVariant(
  c: PoolClient,
  opts?: { usdAmount?: string | null },
): Promise<string> {
  const slug = `quo-${randomUUID().slice(0, 8)}`;
  const product = await c.query<{ id: string }>(
    `INSERT INTO products (title, slug, status, description)
     VALUES ($1, $2, 'active', 't') RETURNING id`,
    [`P-${slug}`, slug],
  );
  const usdAmount = opts?.usdAmount === undefined ? "12.50" : opts.usdAmount;
  const variant = await c.query<{ id: string }>(
    `INSERT INTO product_variants (
       product_id, name, fulfillment_type, price_mode, list_price, is_enabled,
       price_client_usd_mode, price_client_usd_amount, price_base_usd) VALUES ($1, 'v1', 'manual_chat', 'fixed', '10.00', true, 'manual', $2::numeric, $2::numeric)
     RETURNING id`,
    [product.rows[0].id, usdAmount],
  );
  return variant.rows[0].id;
}

async function seedUsdVariant(
  c: PoolClient,
  opts?: { usdAmount?: string; cost?: { amount: string; currency: "USD" | "BOB" } },
): Promise<string> {
  const slug = `quo-${randomUUID().slice(0, 8)}`;
  const product = await c.query<{ id: string }>(
    `INSERT INTO products (title, slug, status, description)
     VALUES ($1, $2, 'active', 't') RETURNING id`,
    [`P-${slug}`, slug],
  );
  const cost = opts?.cost ?? null;
  const variant = await c.query<{ id: string }>(
    `INSERT INTO product_variants (
       product_id, name, fulfillment_type, price_mode, list_price, is_enabled,
       price_client_usd_mode, price_client_usd_amount,
       cost_amount, cost_currency, price_base_usd) VALUES ($1, 'v1', 'manual_chat', 'fixed', '10.00', true,
               'manual', $2::numeric, $3::numeric, $4, $2::numeric)
     RETURNING id`,
    [product.rows[0].id, opts?.usdAmount ?? "12.50", cost?.amount ?? null, cost?.currency ?? null],
  );
  return variant.rows[0].id;
}

async function writeCounts(c: PoolClient): Promise<Record<string, number>> {
  const result: Record<string, number> = {};
  for (const table of [
    "orders",
    "order_items",
    "stock_units",
    "payments",
    "idempotency_keys",
  ]) {
    const row = await c.query<{ n: number }>(`SELECT count(*)::int AS n FROM ${table}`);
    result[table] = row.rows[0].n;
  }
  return result;
}

test("quote no escribe y devuelve el total del servidor (AC-SF-05)", async (t) => {
  if (!isHappyPathAvailable()) {
    t.skip("playnex_test no disponible");
    return;
  }
  await withTestTransaction(await testPool(), async (c) => {
    await seedRate(c);
    const variantId = await seedVariant(c, { usdAmount: "12.50" });
    const before = await writeCounts(c);

    const result = await quoteOrder(
      { pool: queryable(c) },
      {
        lines: [{ variantId, quantity: 2 }],
        currency: "BOB",
        session: null,
      },
    );

    assert.equal(result.currency, "BOB");
    assert.equal(result.fxRateToBob, "6.960000");
    assert.equal(result.lines.length, 1);
    assert.equal(result.lines[0]?.status, "priced");
    // Vista Bs derivada del precio base USD (12.50 × 6.96 = 87.00).
    assert.equal(result.lines[0]?.status === "priced" && result.lines[0].unitPrice, "87.00");
    assert.equal(result.lines[0]?.status === "priced" && result.lines[0].lineTotal, "174.00");
    assert.equal(result.subtotal, "174.00");
    assert.equal(result.total, "174.00");

    assert.deepEqual(await writeCounts(c), before);
  });
});

test("(S4) quote reseller ignora reseller_discount_pct igual que createOrder", async (t) => {
  if (!isHappyPathAvailable()) {
    t.skip("playnex_test no disponible");
    return;
  }
  await withTestTransaction(await testPool(), async (c) => {
    await seedRate(c);
    await c.query(
      `UPDATE store_settings SET reseller_discount_pct = '10.00' WHERE id = true`,
    );
    const slug = `quo-${randomUUID().slice(0, 8)}`;
    const product = await c.query<{ id: string }>(
      `INSERT INTO products (title, slug, status, description)
       VALUES ($1, $2, 'active', 't') RETURNING id`,
      [`P-${slug}`, slug],
    );
    const variant = await c.query<{ id: string }>(
      `INSERT INTO product_variants (
         product_id, name, fulfillment_type, price_mode, list_price, is_enabled,
         price_client_usd_mode, price_client_usd_amount,
         price_reseller_usd_mode, price_reseller_usd_amount, price_base_usd) VALUES ($1, 'v1', 'manual_chat', 'fixed', '100.00', true,
                 'manual', 100.00, 'manual', 100.00, 100.00)
       RETURNING id`,
      [product.rows[0].id],
    );
    const variantId = variant.rows[0].id;

    const reseller = await quoteOrder(
      { pool: queryable(c) },
      {
        lines: [{ variantId, quantity: 2 }],
        currency: "BOB",
        session: { userId: randomUUID(), role: "reseller" },
      },
    );
    assert.equal(reseller.lines[0]?.status, "priced");
    // Sin descuento global: 100.00 USD y vista Bs (× 6.96): 696.00 × 2 = 1392.00.
    assert.equal(reseller.lines[0]?.status === "priced" && reseller.lines[0].unitPrice, "696.00");
    assert.equal(reseller.lines[0]?.status === "priced" && reseller.lines[0].lineTotal, "1392.00");
    assert.equal(reseller.subtotal, "1392.00");
    assert.equal(reseller.total, "1392.00");

    // El descuento de revendedor no toca la cotización de un cliente normal.
    const client = await quoteOrder(
      { pool: queryable(c) },
      {
        lines: [{ variantId, quantity: 2 }],
        currency: "BOB",
        session: null,
      },
    );
    assert.equal(client.total, "1392.00");

    // S4: el quote reseller ya no lee store_settings.
    const noSettings = {
      query: ((text: string, params?: unknown[]) => {
        if (/FROM\s+store_settings/i.test(text)) {
          return Promise.resolve({ rows: [], rowCount: 0 });
        }
        return c.query(text, params);
      }) as PoolClient["query"],
    };
    const withoutSettings = await quoteOrder(
      { pool: noSettings },
      {
        lines: [{ variantId, quantity: 1 }],
        currency: "BOB",
        session: { userId: randomUUID(), role: "reseller" },
      },
    );
    assert.equal(withoutSettings.total, "696.00");
  });
});

test("quote sin tasa USD→BOB: FX_RATE_MISSING y cero escrituras (AC-SF-06)", async (t) => {
  if (!isHappyPathAvailable()) {
    t.skip("playnex_test no disponible");
    return;
  }
  await withTestTransaction(await testPool(), async (c) => {
    const variantId = await seedVariant(c);
    const before = await writeCounts(c);
    // `exchange_rates` es append-only: se simula la ausencia de tasa en la lectura.
    const noFx = {
      query: ((text: string, params?: unknown[]) => {
        if (/FROM\s+exchange_rates/i.test(text)) {
          return Promise.resolve({ rows: [], rowCount: 0 });
        }
        return c.query(text, params);
      }) as PoolClient["query"],
    };

    await assert.rejects(
      () =>
        quoteOrder(
          { pool: noFx },
          {
            lines: [{ variantId, quantity: 1 }],
            currency: "BOB",
            session: null,
          },
        ),
      (error: unknown) =>
        error instanceof BusinessError && error.code === FX_RATE_MISSING,
    );

    assert.deepEqual(await writeCounts(c), before);
  });
});

test("variante inexistente o sin precio: línea unavailable, no tumba el quote", async (t) => {
  if (!isHappyPathAvailable()) {
    t.skip("playnex_test no disponible");
    return;
  }
  await withTestTransaction(await testPool(), async (c) => {
    await seedRate(c);
    const pricedVariant = await seedVariant(c, { usdAmount: "5.00" });
    const withoutPrice = await seedVariant(c, { usdAmount: null });

    const result = await quoteOrder(
      { pool: queryable(c) },
      {
        lines: [
          { variantId: pricedVariant, quantity: 1 },
          { variantId: withoutPrice, quantity: 1 },
          { variantId: randomUUID(), quantity: 1 },
        ],
        currency: "BOB",
        session: null,
      },
    );

    assert.equal(result.lines[0]?.status, "priced");
    assert.equal(result.lines[1]?.status, "unavailable");
    assert.equal(
      result.lines[1]?.status === "unavailable" && result.lines[1].code,
      "VARIANT_PRICE_INCOMPLETE",
    );
    // No se revela si la variante existe: mismo código que "no disponible".
    assert.equal(
      result.lines[2]?.status === "unavailable" && result.lines[2].code,
      "VARIANT_UNAVAILABLE",
    );
    assert.equal(result.total, "34.80");
  });
});

test("quote USD sin tasa y sin conversión: 200 con fxRateToBob null (AC-MR-12)", async (t) => {
  if (!isHappyPathAvailable()) {
    t.skip("playnex_test no disponible");
    return;
  }
  await withTestTransaction(await testPool(), async (c) => {
    // Slot manual USD con costo en USD: ninguna línea necesita convertir.
    const variantId = await seedUsdVariant(c, {
      usdAmount: "12.50",
      cost: { amount: "8.0000", currency: "USD" },
    });
    const before = await writeCounts(c);
    const noFx = {
      query: ((text: string, params?: unknown[]) => {
        if (/FROM\s+exchange_rates/i.test(text)) {
          return Promise.resolve({ rows: [], rowCount: 0 });
        }
        return c.query(text, params);
      }) as PoolClient["query"],
    };

    const result = await quoteOrder(
      { pool: noFx },
      {
        lines: [{ variantId, quantity: 2 }],
        currency: "USD",
        session: null,
      },
    );

    assert.equal(result.currency, "USD");
    assert.equal(result.fxRateToBob, null);
    assert.equal(result.total, "25.00");
    assert.equal(result.lines[0]?.status, "priced");
    assert.deepEqual(await writeCounts(c), before);
  });
});

test("quote USD sin tasa con una línea que requiere conversión: FX_RATE_MISSING (AC-MR-12)", async (t) => {
  if (!isHappyPathAvailable()) {
    t.skip("playnex_test no disponible");
    return;
  }
  await withTestTransaction(await testPool(), async (c) => {
    const slug = `quo-${randomUUID().slice(0, 8)}`;
    const product = await c.query<{ id: string }>(
      `INSERT INTO products (title, slug, status, description)
       VALUES ($1, $2, 'active', 't') RETURNING id`,
      [`P-${slug}`, slug],
    );
    // Slot USD derivado con costo BOB: necesita la tasa para convertir.
    await c.query(
      `INSERT INTO product_variants (
         product_id, name, fulfillment_type, price_mode, list_price, is_enabled,
         price_client_usd_mode, price_client_usd_margin_pct,
         cost_amount, cost_currency, price_base_mode, markup_bolivia_client_pct, markup_bolivia_reseller_pct, markup_foreign_client_pct, markup_foreign_reseller_pct) VALUES ($1, 'v1', 'manual_chat', 'fixed', '10.00', true,
                 'derived', 10, 50.0000, 'BOB', 'derived', 10, 10, 10, 10)`,
      [product.rows[0].id],
    );
    const variant = await c.query<{ id: string }>(
      `SELECT id FROM product_variants WHERE product_id = $1`,
      [product.rows[0].id],
    );
    const noFx = {
      query: ((text: string, params?: unknown[]) => {
        if (/FROM\s+exchange_rates/i.test(text)) {
          return Promise.resolve({ rows: [], rowCount: 0 });
        }
        return c.query(text, params);
      }) as PoolClient["query"],
    };

    await assert.rejects(
      () =>
        quoteOrder(
          { pool: noFx },
          {
            lines: [{ variantId: variant.rows[0].id, quantity: 1 }],
            currency: "USD",
            session: null,
          },
        ),
      (error: unknown) =>
        error instanceof BusinessError && error.code === FX_RATE_MISSING,
    );
  });
});

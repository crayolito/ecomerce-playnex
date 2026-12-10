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
  opts?: { bobAmount?: string | null },
): Promise<string> {
  const slug = `quo-${randomUUID().slice(0, 8)}`;
  const product = await c.query<{ id: string }>(
    `INSERT INTO products (title, slug, status, description)
     VALUES ($1, $2, 'active', 't') RETURNING id`,
    [`P-${slug}`, slug],
  );
  const variant = await c.query<{ id: string }>(
    `INSERT INTO product_variants (
       product_id, name, fulfillment_type, price_mode, list_price, is_enabled,
       price_client_bob_mode, price_client_bob_amount
     ) VALUES ($1, 'v1', 'manual_chat', 'fixed', '10.00', true, 'manual', $2::numeric)
     RETURNING id`,
    [product.rows[0].id, opts?.bobAmount === undefined ? "12.50" : opts.bobAmount],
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
    const variantId = await seedVariant(c, { bobAmount: "12.50" });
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
    assert.equal(result.lines[0]?.status === "priced" && result.lines[0].unitPrice, "12.50");
    assert.equal(result.lines[0]?.status === "priced" && result.lines[0].lineTotal, "25.00");
    assert.equal(result.subtotal, "25.00");
    assert.equal(result.total, "25.00");

    assert.deepEqual(await writeCounts(c), before);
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
    const pricedVariant = await seedVariant(c, { bobAmount: "5.00" });
    const withoutPrice = await seedVariant(c, { bobAmount: null });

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
    assert.equal(result.total, "5.00");
  });
});

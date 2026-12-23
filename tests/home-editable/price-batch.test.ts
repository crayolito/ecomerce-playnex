import assert from "node:assert/strict";
import { after, test } from "node:test";
import pg from "pg";
import type { Pool, PoolClient } from "pg";
import {
  FX_RATE_MISSING,
  PRICE_BELOW_COST,
  PRICE_MARGIN_AT_RISK,
  VARIANT_NOT_FOUND,
  VARIANT_PRICE_INCOMPLETE,
} from "../../src/lib/errors/codes.ts";
import { BusinessError } from "../../src/lib/errors/problem.ts";
import type { SessionDTO } from "../../src/lib/session/types.ts";
import {
  resolveUnitPricesBatch,
  resolveUnitPrice,
  type BatchPriceResult,
} from "../../src/features/product-detail/lib/price-resolver.ts";

const customer: SessionDTO = { userId: "u-customer", role: "customer" };
const reseller: SessionDTO = { userId: "u-reseller", role: "reseller" };

async function singleResult(
  variantId: string,
  session: SessionDTO | null,
  currency: string,
  db: PoolClient,
): Promise<
  | { ok: true; price: Awaited<ReturnType<typeof resolveUnitPrice>> }
  | { ok: false; code: string }
> {
  try {
    const price = await resolveUnitPrice({
      variantId,
      session,
      currency,
      pool: db,
    });
    return { ok: true, price };
  } catch (error) {
    assert.ok(error instanceof BusinessError, String(error));
    return { ok: false, code: error.code };
  }
}

function assertParity(
  batch: BatchPriceResult,
  single: Awaited<ReturnType<typeof singleResult>>,
  label: string,
): void {
  if (single.ok) {
    assert.equal(batch.ok, true, `${label}: se esperaba ok`);
    if (batch.ok) {
      assert.deepEqual(batch.price, single.price, label);
    }
    return;
  }
  assert.equal(batch.ok, false, `${label}: se esperaba error ${single.code}`);
  if (!batch.ok) {
    assert.equal(batch.code, single.code, label);
  }
}

const SLOT_COLUMNS = [
  "price_client_bob_mode",
  "price_client_bob_amount",
  "price_client_bob_margin_pct",
  "price_client_usd_mode",
  "price_client_usd_amount",
  "price_client_usd_margin_pct",
  "price_reseller_bob_mode",
  "price_reseller_bob_amount",
  "price_reseller_bob_margin_pct",
  "price_reseller_usd_mode",
  "price_reseller_usd_amount",
  "price_reseller_usd_margin_pct",
] as const;
type SlotColumn = (typeof SLOT_COLUMNS)[number];
type VariantSeed = {
  slots?: Partial<Record<SlotColumn, string | null>>;
  cost?: { amount: string; currency: "USD" | "BOB" } | null;
  productStatus?: "active" | "hidden";
  variantDeleted?: boolean;
};

let pool: Pool | null = null;
let dbUrl = "";

async function seedVariant(c: PoolClient, seed: VariantSeed = {}): Promise<string> {
  const suffix = Math.random().toString(36).slice(2, 10);
  const category = await c.query<{ id: string }>(
    `INSERT INTO categories (name, slug) VALUES ($1, $2) RETURNING id`,
    [`cat ${suffix}`, `cat-${suffix}`],
  );
  const product = await c.query<{ id: string }>(
    `INSERT INTO products (category_id, title, slug, status)
     VALUES ($1, $2, $3, $4) RETURNING id`,
    [
      category.rows[0].id,
      `prod ${suffix}`,
      `prod-${suffix}`,
      seed.productStatus ?? "active",
    ],
  );
  const columns: string[] = [
    "product_id",
    "name",
    "fulfillment_type",
    "price_mode",
    "list_price",
    "is_enabled",
  ];
  const values: unknown[] = [
    product.rows[0].id,
    `var ${suffix}`,
    "own_stock",
    "fixed",
    "1",
    true,
  ];
  if (seed.cost) {
    columns.push("cost_amount", "cost_currency");
    values.push(seed.cost.amount, seed.cost.currency);
  }
  for (const column of SLOT_COLUMNS) {
    const value = seed.slots?.[column];
    if (value !== undefined) {
      columns.push(column);
      values.push(value);
    }
  }
  const placeholders = values.map((_, i) => `$${i + 1}`).join(", ");
  const variant = await c.query<{ id: string }>(
    `INSERT INTO product_variants (${columns.join(", ")})
     VALUES (${placeholders}) RETURNING id`,
    values,
  );
  if (seed.variantDeleted) {
    await c.query(`UPDATE product_variants SET deleted_at = now() WHERE id = $1`, [
      variant.rows[0].id,
    ]);
  }
  return variant.rows[0].id;
}

async function clearRates(c: PoolClient): Promise<void> {
  await c.query(
    `ALTER TABLE exchange_rates DISABLE TRIGGER trg_exchange_rates_append_only`,
  );
  await c.query(`DELETE FROM exchange_rates`);
}

async function addRate(c: PoolClient, rate: string): Promise<void> {
  await c.query(
    `INSERT INTO exchange_rates (rate, created_at)
     VALUES ($1, '2026-12-14T12:00:00Z'::timestamptz)`,
    [rate],
  );
}

function countingClient(c: PoolClient): { db: PoolClient; queries: () => number } {
  let count = 0;
  const db = new Proxy(c, {
    get(target, prop, receiver) {
      if (prop === "query") {
        return (...args: unknown[]) => {
          count += 1;
          return Reflect.apply(target.query, target, args);
        };
      }
      return Reflect.get(target, prop, receiver);
    },
  });
  return { db, queries: () => count };
}

after(async () => {
  if (pool) await pool.end();
  if (dbUrl) {
    const harness = await import("../../scripts/pg-test-harness.mjs");
    await harness.dropEphemeralTestDatabase(dbUrl);
  }
});

test("T-09 PG: paridad batch vs resolveUnitPrice y ≤3 queries", async (t) => {
  if (!process.env.DATABASE_URL_TEST) {
    t.skip("DATABASE_URL_TEST ausente");
    return;
  }
  const harness = await import("../../scripts/pg-test-harness.mjs");
  if (!harness.isHappyPathAvailable()) {
    t.skip("PG no disponible");
    return;
  }
  const ephemeral = await harness.createEphemeralTestDatabase("pricebatch");
  dbUrl = ephemeral.url;
  pool = new pg.Pool({ connectionString: dbUrl, max: 2 });

  await harness.withTestTransaction(pool, async (c: PoolClient) => {
    await clearRates(c);
    await addRate(c, "6.960000");
    await c.query(`UPDATE store_settings SET min_margin_pct = 20`);

    const manualNoCost = await seedVariant(c, {
      slots: {
        price_client_usd_mode: "manual",
        price_client_usd_amount: "15.50",
        price_reseller_usd_mode: "manual",
        price_reseller_usd_amount: "12.50",
      },
    });
    const manualOkCost = await seedVariant(c, {
      cost: { amount: "10", currency: "USD" },
      slots: {
        price_client_usd_mode: "manual",
        price_client_usd_amount: "15.00",
        price_reseller_usd_mode: "manual",
        price_reseller_usd_amount: "13.00",
      },
    });
    const manualAtRisk = await seedVariant(c, {
      cost: { amount: "10", currency: "USD" },
      slots: {
        price_client_usd_mode: "manual",
        price_client_usd_amount: "11.50",
      },
    });
    const manualBelowCost = await seedVariant(c, {
      cost: { amount: "10", currency: "USD" },
      slots: {
        price_client_usd_mode: "manual",
        price_client_usd_amount: "9.50",
      },
    });
    const derivedUsd = await seedVariant(c, {
      cost: { amount: "10", currency: "USD" },
      slots: {
        price_client_usd_mode: "derived",
        price_client_usd_margin_pct: "20",
      },
    });
    const derivedBobFx = await seedVariant(c, {
      cost: { amount: "10", currency: "USD" },
      slots: {
        price_client_usd_mode: "derived",
        price_client_usd_margin_pct: "20",
        price_reseller_usd_mode: "derived",
        price_reseller_usd_margin_pct: "15",
      },
    });
    const derivedUsdFx = await seedVariant(c, {
      cost: { amount: "696", currency: "BOB" },
      slots: {
        price_client_usd_mode: "derived",
        price_client_usd_margin_pct: "10",
      },
    });
    const incompleteManual = await seedVariant(c, {
      slots: { price_client_usd_mode: "manual" },
    });
    const incompleteDerived = await seedVariant(c, {
      cost: { amount: "10", currency: "USD" },
      slots: { price_client_usd_mode: "derived" },
    });
    const hiddenProduct = await seedVariant(c, {
      productStatus: "hidden",
      slots: {
        price_client_usd_mode: "manual",
        price_client_usd_amount: "20.00",
      },
    });
    const deletedVariant = await seedVariant(c, {
      variantDeleted: true,
      slots: {
        price_client_usd_mode: "manual",
        price_client_usd_amount: "20.00",
      },
    });

    const ids = [
      manualNoCost,
      manualOkCost,
      manualAtRisk,
      manualBelowCost,
      derivedUsd,
      derivedBobFx,
      derivedUsdFx,
      incompleteManual,
      incompleteDerived,
      hiddenProduct,
      deletedVariant,
      "0192f5d0-0000-7000-8000-000000000099",
    ];

    for (const currency of ["BOB", "USD"]) {
      for (const session of [customer, reseller, null] as const) {
        const batch = await resolveUnitPricesBatch({
          variantIds: ids,
          session,
          currency,
          db: c,
        });
        assert.equal(batch.length, ids.length);
        for (let i = 0; i < ids.length; i += 1) {
          const single = await singleResult(ids[i], session, currency, c);
          assertParity(
            batch[i],
            single,
            `${currency}/${session?.role ?? "guest"}/${ids[i]}`,
          );
        }
      }
    }

    const dup = await resolveUnitPricesBatch({
      variantIds: [manualNoCost, manualNoCost],
      session: customer,
      currency: "BOB",
      db: c,
    });
    assert.equal(dup.length, 2);
    assert.equal(dup[0].ok, true);
    assert.deepEqual(dup[0], dup[1]);

    const zero = countingClient(c);
    await resolveUnitPricesBatch({
      variantIds: [],
      session: customer,
      currency: "BOB",
      db: zero.db,
    });
    assert.equal(zero.queries(), 0);

    const validEight = [
      manualNoCost,
      manualOkCost,
      manualAtRisk,
      derivedUsd,
      derivedBobFx,
      derivedUsdFx,
      incompleteManual,
      incompleteDerived,
    ];
    for (const subset of [validEight.slice(0, 4), validEight]) {
      const counted = countingClient(c);
      const results = await resolveUnitPricesBatch({
        variantIds: subset,
        session: customer,
        currency: "BOB",
        db: counted.db,
      });
      assert.equal(results.length, subset.length);
      assert.ok(
        counted.queries() <= 3,
        `batch de ${subset.length} usó ${counted.queries()} queries`,
      );
    }

    await clearRates(c);
    const fxBatch = await resolveUnitPricesBatch({
      variantIds: [derivedBobFx, manualNoCost],
      session: customer,
      currency: "BOB",
      db: c,
    });
    assert.deepEqual(fxBatch[0], {
      ok: false,
      variantId: derivedBobFx,
      code: FX_RATE_MISSING,
    });
    assert.deepEqual(fxBatch[1], {
      ok: false,
      variantId: manualNoCost,
      code: FX_RATE_MISSING,
    });
    assertParity(
      fxBatch[0],
      await singleResult(derivedBobFx, customer, "BOB", c),
      "FX_RATE_MISSING",
    );
    const usdNoFx = await resolveUnitPricesBatch({
      variantIds: [manualNoCost],
      session: customer,
      currency: "USD",
      db: c,
    });
    assert.equal(usdNoFx[0].ok, true);
    if (usdNoFx[0].ok) assert.equal(usdNoFx[0].price.amount, "15.50");

    const codes = await resolveUnitPricesBatch({
      variantIds: [manualAtRisk, manualBelowCost, incompleteManual, hiddenProduct],
      session: customer,
      currency: "USD",
      db: c,
    });
    assert.equal(codes[0].ok, false);
    if (!codes[0].ok) assert.equal(codes[0].code, PRICE_MARGIN_AT_RISK);
    assert.equal(codes[1].ok, false);
    if (!codes[1].ok) assert.equal(codes[1].code, PRICE_BELOW_COST);
    assert.equal(codes[2].ok, false);
    if (!codes[2].ok) assert.equal(codes[2].code, VARIANT_PRICE_INCOMPLETE);
    assert.equal(codes[3].ok, false);
    if (!codes[3].ok) assert.equal(codes[3].code, VARIANT_NOT_FOUND);
  });
});

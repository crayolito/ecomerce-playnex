import assert from "node:assert/strict";
import { after, test } from "node:test";
import type { Pool, PoolClient } from "pg";
import {
  ensureSchemaOnce,
  isHappyPathAvailable,
  openHarnessPool,
  resolveTestDatabaseUrl,
  withTestTransaction,
} from "../../scripts/pg-test-harness.mjs";
import { PRICE_BELOW_COST, PRICE_MARGIN_AT_RISK } from "../../src/lib/errors/codes.ts";
import { BusinessError } from "../../src/lib/errors/problem.ts";
import type { SessionDTO } from "../../src/lib/session/types.ts";
import { evaluateMarginRisk } from "../../src/features/product-detail/lib/price-margin-guard.ts";
import { resolveUnitPrice } from "../../src/features/product-detail/lib/price-resolver.ts";

const customer: SessionDTO = { userId: "u-customer", role: "customer" };

let sharedPool: Pool | null = null;
let schemaReady = false;

async function testPool(): Promise<Pool> {
  if (sharedPool) return sharedPool;
  const raw = resolveTestDatabaseUrl();
  assert.ok(raw);
  const url = new URL(raw);
  if (!url.searchParams.has("sslmode")) url.searchParams.set("sslmode", "disable");
  if (!schemaReady) {
    ensureSchemaOnce(url.toString());
    schemaReady = true;
  }
  sharedPool = (await openHarnessPool(url.toString())) as Pool;
  return sharedPool;
}

after(async () => {
  await sharedPool?.end();
});

async function inTx(t: { skip: (reason?: string) => void }, fn: (c: PoolClient) => Promise<void>): Promise<void> {
  if (!isHappyPathAvailable()) {
    console.log("PRICE_MARGIN_PG_GATED: sin playnex_test");
    t.skip("playnex_test no disponible");
    return;
  }
  await withTestTransaction(await testPool(), fn);
}

async function rejectsWithCode(promise: Promise<unknown>, code: string): Promise<void> {
  await assert.rejects(promise, (error: unknown) => {
    assert.ok(error instanceof BusinessError, "error de negocio tipado");
    assert.equal(error.code, code);
    return true;
  });
}

type Seed = {
  slot?: "manual" | "derived";
  amount?: string;
  marginPct?: string;
  cost?: string | null;
  costCurrency?: "USD" | "BOB";
  minMarginPct?: string;
};

async function seedVariant(c: PoolClient, seed: Seed = {}): Promise<string> {
  const suffix = Math.random().toString(36).slice(2, 10);
  const category = await c.query<{ id: string }>(
    `INSERT INTO categories (name, slug) VALUES ($1, $2) RETURNING id`,
    [`cat ${suffix}`, `cat-${suffix}`],
  );
  const product = await c.query<{ id: string }>(
    `INSERT INTO products (category_id, title, slug, status) VALUES ($1, $2, $3, 'active') RETURNING id`,
    [category.rows[0].id, `prod ${suffix}`, `prod-${suffix}`],
  );
  const columns = [
    "product_id", "name", "fulfillment_type", "price_mode", "list_price", "is_enabled",
    "price_base_mode",
  ];
  const values: unknown[] = [
    product.rows[0].id, `var ${suffix}`, "own_stock", "fixed", "1", true, seed.slot ?? "manual",
  ];
  if ((seed.slot ?? "manual") === "manual") {
    columns.push("price_base_usd");
    values.push(seed.amount ?? "0.00");
  } else {
    columns.push("markup_bolivia_client_pct", "markup_foreign_client_pct");
    values.push(seed.marginPct ?? "0", seed.marginPct ?? "0");
  }
  if (seed.cost !== null) {
    columns.push("cost_amount", "cost_currency");
    values.push(seed.cost ?? null, seed.costCurrency ?? "USD");
  }
  const placeholders = values.map((_, i) => `$${i + 1}`).join(", ");
  const variant = await c.query<{ id: string }>(
    `INSERT INTO product_variants (${columns.join(", ")}) VALUES (${placeholders}) RETURNING id`,
    values,
  );
  await c.query(`UPDATE store_settings SET min_margin_pct = $1`, [seed.minMarginPct ?? "50"]);
  return variant.rows[0].id;
}

async function addRate(c: PoolClient, rate: string): Promise<void> {
  await c.query(
    `INSERT INTO exchange_rates (rate, created_at) VALUES ($1, '2999-01-01T00:00:00Z'::timestamptz)`,
    [rate],
  );
}

/** AC-MARGEN-1/2: el manual bajo el margen mínimo ya no resuelve (D-1, fail-closed por slot). */
test("AC-MARGEN-2: manual ≥ costo pero bajo min_margin_pct → PRICE_MARGIN_AT_RISK", async (t) => {
  await inTx(t, async (c) => {
    // costo 90, margen mínimo 50% → piso 135; manual 100 ≥ costo y < 135.
    const variantId = await seedVariant(c, { amount: "100.00", cost: "90.0000", minMarginPct: "50" });
    await rejectsWithCode(
      resolveUnitPrice({ variantId, session: customer, currency: "USD", pool: c }),
      PRICE_MARGIN_AT_RISK,
    );
  });
});

test("AC-MARGEN-2: borde exacto — igual al mínimo resuelve, un centavo menos no", async (t) => {
  await inTx(t, async (c) => {
    const exactly = await seedVariant(c, { amount: "135.00", cost: "90.0000", minMarginPct: "50" });
    const price = await resolveUnitPrice({ variantId: exactly, session: customer, currency: "USD", pool: c });
    assert.equal(price.amount, "135.00");

    const oneCentBelow = await seedVariant(c, { amount: "134.99", cost: "90.0000", minMarginPct: "50" });
    await rejectsWithCode(
      resolveUnitPrice({ variantId: oneCentBelow, session: customer, currency: "USD", pool: c }),
      PRICE_MARGIN_AT_RISK,
    );
  });
});

test("AC-MARGEN-2: con costo en BOB el mínimo se calcula en la moneda base (USD)", async (t) => {
  await inTx(t, async (c) => {
    await addRate(c, "6.960000");
    // 696 BOB / 6.96 = 100 USD; +20% = 120 USD.
    const ok = await seedVariant(c, {
      amount: "120.00", cost: "696.0000", costCurrency: "BOB", minMarginPct: "20",
    });
    assert.equal(
      (await resolveUnitPrice({ variantId: ok, session: customer, currency: "USD", pool: c })).amount,
      "120.00",
    );

    const risk = await seedVariant(c, {
      amount: "119.99", cost: "696.0000", costCurrency: "BOB", minMarginPct: "20",
    });
    await rejectsWithCode(
      resolveUnitPrice({ variantId: risk, session: customer, currency: "USD", pool: c }),
      PRICE_MARGIN_AT_RISK,
    );
  });
});

test("AC-MARGEN-2: el piso de costo sigue ganando como motivo; derived no se marca", async (t) => {
  await inTx(t, async (c) => {
    const belowCost = await seedVariant(c, { amount: "89.99", cost: "90.0000", minMarginPct: "50" });
    await rejectsWithCode(
      resolveUnitPrice({ variantId: belowCost, session: customer, currency: "USD", pool: c }),
      PRICE_BELOW_COST,
    );

    // derived con margen 10% (< min 50%): su margen es explícito y no se evalúa.
    const derived = await seedVariant(c, {
      slot: "derived", marginPct: "10", cost: "90.0000", minMarginPct: "50",
    });
    const price = await resolveUnitPrice({ variantId: derived, session: customer, currency: "USD", pool: c });
    assert.equal(price.priceMode, "derived");
    assert.equal(price.amount, "99.00"); // 90 × 1.10 en base USD
  });
});

test("AC-MARGEN-2: sin costo conocido no hay margen que evaluar", async (t) => {
  await inTx(t, async (c) => {
    const variantId = await seedVariant(c, { amount: "1.00", cost: null, minMarginPct: "50" });
    assert.equal(
      (await resolveUnitPrice({ variantId, session: customer, currency: "USD", pool: c })).amount,
      "1.00",
    );
  });
});

test("AC-MARGEN-3: evaluateMarginRisk expone mínimo y diferencia para la UI", async (t) => {
  await inTx(t, async (c) => {
    await c.query(`UPDATE store_settings SET min_margin_pct = 50`);
    const risk = await evaluateMarginRisk(c, { amount: "100.00", costInSameCurrency: "90.0000" });
    assert.deepEqual(risk, {
      minMarginPct: "50.00",
      minimumAmount: "135.0000",
      difference: "35.0000",
      atRisk: true,
    });

    const healthy = await evaluateMarginRisk(c, { amount: "140.00", costInSameCurrency: "90.0000" });
    assert.equal(healthy.atRisk, false);
    assert.equal(healthy.difference, "-5.0000");
  });
});

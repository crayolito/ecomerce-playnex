import assert from "node:assert/strict";
import { applyLegacyRolePrices, seedPricedVariant } from "../helpers/pricing-fixtures.ts";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";
import type { Pool, PoolClient } from "pg";
import {
  ensureSchemaOnce,
  isHappyPathAvailable,
  openHarnessPool,
  resolveTestDatabaseUrl,
  withTestTransaction,
} from "../../scripts/pg-test-harness.mjs";
import {
  ERROR_HTTP_STATUS,
  FX_RATE_MISSING,
  PRICE_BELOW_COST,
  PRICE_CURRENCY_INVALID,
  PRICE_MODE_INVALID,
  VARIANT_NOT_FOUND,
  VARIANT_PRICE_INCOMPLETE,
} from "../../src/lib/errors/codes.ts";
import { BusinessError, toProblemDetails } from "../../src/lib/errors/problem.ts";
import type { SessionDTO } from "../../src/lib/session/types.ts";
import { compareDecimal, divideDecimalCeil, multiplyDecimal } from "../../src/features/product-detail/lib/price-decimal.ts";
import { assertNotBelowCost } from "../../src/features/product-detail/lib/price-floor.ts";
import { convertCostToCurrency, loadLatestUsdToBobRate } from "../../src/features/product-detail/lib/price-fx.ts";
import { resolveUnitPrice, resolveUnitPricesBatch } from "../../src/features/product-detail/lib/price-resolver.ts";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DECIMAL_RE = /^\d+(\.\d+)?$/;

const reseller: SessionDTO = { userId: "u-reseller", role: "reseller" };
const customer: SessionDTO = { userId: "u-customer", role: "customer" };
const admin: SessionDTO = { userId: "u-admin", role: "admin" };

async function rejectsWithCode(promise: Promise<unknown>, code: string): Promise<void> {
  await assert.rejects(promise, (error: unknown) => {
    assert.ok(error instanceof BusinessError, "error de negocio tipado");
    assert.equal(error.code, code);
    assert.match(error.correlationId, UUID_RE);
    return true;
  });
}

function throwsWithCode(fn: () => unknown, code: string): void {
  assert.throws(fn, (error: unknown) => {
    assert.ok(error instanceof BusinessError);
    assert.equal(error.code, code);
    return true;
  });
}

// ---------------------------------------------------------------------------
// Sin BD: contrato de errores, aritmética decimal, conversión FX, piso, fuente.
// ---------------------------------------------------------------------------

test("códigos de precio: HTTP del contrato y Problem Details sin internos", () => {
  for (const code of [PRICE_CURRENCY_INVALID, PRICE_MODE_INVALID, VARIANT_PRICE_INCOMPLETE, PRICE_BELOW_COST]) {
    assert.equal(ERROR_HTTP_STATUS[code], 422, code);
  }
  assert.equal(ERROR_HTTP_STATUS[FX_RATE_MISSING], 503);
  assert.equal(ERROR_HTTP_STATUS[VARIANT_NOT_FOUND], 404);
  const problem = toProblemDetails(new BusinessError(PRICE_BELOW_COST));
  assert.equal(problem.code, PRICE_BELOW_COST);
  assert.equal(problem.status, 422);
  assert.match(problem.correlationId, UUID_RE);
});

test("decimal: multiplicación exacta, división con techo y comparación", () => {
  assert.equal(multiplyDecimal("10.0000", "6.960000"), "69.6000000000");
  assert.equal(multiplyDecimal("0.1", "0.2"), "0.02");
  // Enteros (scale 0): el format no debe inventar punto decimal.
  assert.equal(multiplyDecimal("2", "3"), "6");
  assert.equal(multiplyDecimal("10", "10"), "100");
  // scale === 1: el punto decimal es obligatorio (mutar a scale<=1 lo rompe).
  assert.equal(multiplyDecimal("0.1", "1"), "0.1");
  assert.equal(multiplyDecimal("1", "0.5"), "0.5");
  assert.equal(divideDecimalCeil("696", "6.960000", 10), "100.0000000000");
  assert.equal(divideDecimalCeil("100", "3", 10), "33.3333333334");
  assert.equal(divideDecimalCeil("1", "8", 2), "0.13");
  assert.throws(() => divideDecimalCeil("1", "0", 2), /división por cero/);
  assert.throws(() => multiplyDecimal("-1", "2"), /decimal inválido/);
  assert.throws(() => multiplyDecimal("1e3", "2"), /decimal inválido/);
  assert.equal(compareDecimal("1.50", "1.5"), 0);
  assert.equal(compareDecimal("1.49", "1.5"), -1);
  assert.equal(compareDecimal("10", "9.99"), 1);
  assert.equal(compareDecimal("0.05", "0.5"), -1);
});

test("fx: USD→BOB multiplica, BOB→USD divide, misma moneda es identidad", () => {
  assert.equal(convertCostToCurrency("10.0000", "USD", "BOB", "6.960000"), "69.6000000000");
  assert.equal(convertCostToCurrency("696.0000", "BOB", "USD", "6.960000"), "100.0000000000");
  assert.equal(convertCostToCurrency("12.5000", "USD", "USD", null), "12.5000");
  assert.equal(convertCostToCurrency("12.5000", "BOB", "BOB", "6.960000"), "12.5000");
});

test("fx: sin tasa y con conversión necesaria → FX_RATE_MISSING", () => {
  throwsWithCode(() => convertCostToCurrency("10.0000", "USD", "BOB", null), FX_RATE_MISSING);
  throwsWithCode(() => convertCostToCurrency("10.0000", "BOB", "USD", null), FX_RATE_MISSING);
});

test("fx: loadLatestUsdToBobRate devuelve la tasa o null sin filas", async () => {
  const empty = { query: async () => ({ rows: [] }) } as unknown as Pool;
  assert.equal(await loadLatestUsdToBobRate(empty), null);
  const withRow = { query: async () => ({ rows: [{ rate: "6.960000" }] }) } as unknown as Pool;
  assert.equal(await loadLatestUsdToBobRate(withRow), "6.960000");
});

test("piso: amount < costo falla; igual o mayor pasa; sin costo no valida", () => {
  throwsWithCode(() => assertNotBelowCost("69.59", "69.6000000000"), PRICE_BELOW_COST);
  assertNotBelowCost("69.60", "69.6000000000");
  assertNotBelowCost("69.61", "69.6000000000");
  assertNotBelowCost("0.00", null);
  throwsWithCode(() => assertNotBelowCost("9.99", "10"), PRICE_BELOW_COST);
});

test("moneda inválida se rechaza antes de tocar BD", async () => {
  const forbidden = {
    query: async () => {
      throw new Error("no debe consultar BD con moneda inválida");
    },
  } as unknown as Pool;
  for (const currency of ["VES", "", "bob", "usd", "EUR"]) {
    await rejectsWithCode(
      resolveUnitPrice({ variantId: "0192f5d0-0000-7000-8000-000000000001", session: null, currency, pool: forbidden }),
      PRICE_CURRENCY_INVALID,
    );
  }
});

test("variantId que no es uuid → VARIANT_NOT_FOUND sin consultar BD", async () => {
  const forbidden = {
    query: async () => {
      throw new Error("no debe consultar BD");
    },
  } as unknown as Pool;
  const valid = "0192f5d0-0000-7000-8000-000000000001";
  for (const variantId of [
    "'; DROP TABLE x;--",
    `x${valid}`,
    `${valid}x`,
    ` ${valid}`,
    `${valid} `,
  ]) {
    await rejectsWithCode(
      resolveUnitPrice({ variantId, session: null, currency: "BOB", pool: forbidden }),
      VARIANT_NOT_FOUND,
    );
  }
});

test("fuente del resolver: sin fórmulas legado ni 'use cache'", () => {
  const dir = join(root, "src/features/product-detail/lib");
  for (const file of ["price-resolver.ts", "price-fx.ts", "price-floor.ts", "price-decimal.ts"]) {
    const src = readFileSync(join(dir, file), "utf8");
    assert.doesNotMatch(src, /unit_price\(/, file);
    assert.doesNotMatch(src, /list_price_from_cost/, file);
    assert.doesNotMatch(src, /reseller_discount_pct/, file);
    assert.doesNotMatch(src, /min_margin_pct/, file);
    assert.doesNotMatch(src, /\blist_price\b/, file);
    assert.doesNotMatch(src, /['"]use cache['"]/, file);
    assert.match(src, /import "server-only";/, file);
  }
});

// ---------------------------------------------------------------------------
// Integración playnex_test: UNA TX + ROLLBACK por test.
// ---------------------------------------------------------------------------

type SlotColumn = `price_${"client"|"reseller"}_${"bob"|"usd"}_${"mode"|"amount"|"margin_pct"}`;
type SlotValues = Partial<Record<SlotColumn, string | null>>;
type VariantSeed = {
  slots?: SlotValues;
  cost?: { amount: string; currency: "USD" | "BOB" } | null;
  isEnabled?: boolean;
  productStatus?: "active" | "hidden";
  variantDeleted?: boolean;
};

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
    console.log("PRICE_RESOLVER_PG_GATED: sin playnex_test");
    t.skip("playnex_test no disponible");
    return;
  }
  await withTestTransaction(await testPool(), fn);
}

async function seedVariant(c: PoolClient, seed: VariantSeed = {}): Promise<string> {
  const suffix = Math.random().toString(36).slice(2, 10);
  const category = await c.query<{ id: string }>(
    `INSERT INTO categories (name, slug) VALUES ($1, $2) RETURNING id`,
    [`cat ${suffix}`, `cat-${suffix}`],
  );
  const product = await c.query<{ id: string }>(
    `INSERT INTO products (category_id, title, slug, status) VALUES ($1, $2, $3, $4) RETURNING id`,
    [category.rows[0].id, `prod ${suffix}`, `prod-${suffix}`, seed.productStatus ?? "active"],
  );
  const columns: string[] = ["product_id", "name", "fulfillment_type", "price_mode", "list_price", "is_enabled"];
  const values: unknown[] = [product.rows[0].id, `var ${suffix}`, "own_stock", "fixed", "1", seed.isEnabled ?? true];
  if (seed.cost) {
    columns.push("cost_amount", "cost_currency");
    values.push(seed.cost.amount, seed.cost.currency);
  }
  const placeholders = values.map((_, i) => `$${i + 1}`).join(", ");
  const variant = await c.query<{ id: string }>(
    `INSERT INTO product_variants (${columns.join(", ")}) VALUES (${placeholders}) RETURNING id`,
    values,
  );
  await applyLegacyRolePrices(c, variant.rows[0].id, seed.slots);
  if (seed.variantDeleted) {
    await c.query(`UPDATE product_variants SET deleted_at = now() WHERE id = $1`, [variant.rows[0].id]);
  }
  return variant.rows[0].id;
}

// created_at explícito: dentro de una TX now() es constante y dos tasas empatarían.
async function addRate(c: PoolClient, rate: string, createdAt: string): Promise<string> {
  const r = await c.query<{ id: string }>(
    `INSERT INTO exchange_rates (rate, created_at) VALUES ($1, $2::timestamptz) RETURNING id`,
    [rate, createdAt],
  );
  return r.rows[0].id;
}

// La tabla es append-only; dentro de la TX se desactiva el trigger y el ROLLBACK lo restaura.
async function clearRates(c: PoolClient): Promise<void> {
  await c.query(`ALTER TABLE exchange_rates DISABLE TRIGGER trg_exchange_rates_append_only`);
  await c.query(`DELETE FROM exchange_rates`);
}

async function setStep(c: PoolClient, step: string): Promise<void> {
  await c.query(`UPDATE store_settings SET price_rounding_step = $1`, [step]);
}

test("manual: client vs reseller devuelven montos distintos en USD; guest ≡ customer ≡ admin", async (t) => {
  await inTx(t, async (c) => {
    const variantId = await seedVariant(c, {
      slots: { price_client_usd_amount: "100.00", price_reseller_usd_amount: "80.00" },
    });
    const guest = await resolveUnitPrice({ variantId, session: null, currency: "USD", pool: c });
    const asCustomer = await resolveUnitPrice({ variantId, session: customer, currency: "USD", pool: c });
    const asAdmin = await resolveUnitPrice({ variantId, session: admin, currency: "USD", pool: c });
    const asReseller = await resolveUnitPrice({ variantId, session: reseller, currency: "USD", pool: c });

    assert.deepEqual(guest, {
      variantId, amount: "100.00", currency: "USD", roleAudience: "client", priceMode: "manual", fxRateUsed: null,
    });
    assert.deepEqual(asCustomer, guest);
    assert.deepEqual(asAdmin, guest);
    assert.deepEqual(asReseller, {
      variantId, amount: "80.00", currency: "USD", roleAudience: "reseller", priceMode: "manual", fxRateUsed: null,
    });
    assert.notEqual(guest.amount, asReseller.amount);
  });
});

test("manual: USD es la base y la vista BOB se calcula con la tasa vigente; misma lectura dos veces → mismo amount", async (t) => {
  await inTx(t, async (c) => {
    await addRate(c, "6.960000", "2999-01-01T00:00:00Z");
    const variantId = await seedVariant(c, {
      slots: {
        price_client_usd_amount: "14.50",
        price_reseller_usd_amount: "11.25",
      },
    });
    const clientBob = await resolveUnitPrice({ variantId, session: null, currency: "BOB", pool: c });
    const clientUsd = await resolveUnitPrice({ variantId, session: null, currency: "USD", pool: c });
    const resellerUsd = await resolveUnitPrice({ variantId, session: reseller, currency: "USD", pool: c });
    const resellerBob = await resolveUnitPrice({ variantId, session: reseller, currency: "BOB", pool: c });
    assert.equal(clientUsd.amount, "14.50");
    assert.equal(clientUsd.currency, "USD");
    assert.equal(clientUsd.fxRateUsed, null);
    // Vista Bs derivada del base USD: 14.50 × 6.96 = 100.92.
    assert.equal(clientBob.amount, "100.92");
    assert.equal(clientBob.currency, "BOB");
    assert.equal(clientBob.fxRateUsed, "6.960000");
    assert.equal(resellerUsd.amount, "11.25");
    assert.equal(resellerBob.amount, "78.30");
    assert.deepEqual(await resolveUnitPrice({ variantId, session: null, currency: "USD", pool: c }), clientUsd);
  });
});

test("manual sin costo en USD no consulta exchange_rates", async (t) => {
  await inTx(t, async (c) => {
    const variantId = await seedVariant(c, {
      slots: { price_client_usd_amount: "50.00" },
    });
    let fxQueries = 0;
    const wrapped = {
      query: async (sql: string | { text: string }, params?: unknown[]) => {
        const text = typeof sql === "string" ? sql : sql.text;
        if (text.includes("exchange_rates")) fxQueries += 1;
        return c.query(sql as never, params as never);
      },
    };
    const price = await resolveUnitPrice({
      variantId,
      session: null,
      currency: "USD",
      pool: wrapped as unknown as Pool,
    });
    assert.equal(price.amount, "50.00");
    assert.equal(price.fxRateUsed, null);
    assert.equal(fxQueries, 0);
  });
});

test("manual: monto USD NULL → VARIANT_PRICE_INCOMPLETE (sin usar BOB legado ni backfill)", async (t) => {
  await inTx(t, async (c) => {
    const variantId = await seedVariant(c, { slots: { price_client_bob_amount: "100.00" } });
    await rejectsWithCode(
      resolveUnitPrice({ variantId, session: null, currency: "USD", pool: c }),
      VARIANT_PRICE_INCOMPLETE,
    );
  });
});

test("derived: cost USD + último rate; insertar rate nuevo cambia la SIGUIENTE lectura y el viejo queda intacto", async (t) => {
  await inTx(t, async (c) => {
    await setStep(c, "0.50");
    const variantId = await seedVariant(c, {
      cost: { amount: "10.0000", currency: "USD" },
      slots: { price_client_usd_mode: "derived", price_client_usd_margin_pct: "20" },
    });
    const r1 = await addRate(c, "6.960000", "2999-01-01T00:00:00Z");

    const first = await resolveUnitPrice({ variantId, session: null, currency: "BOB", pool: c });
    assert.deepEqual(first, {
      variantId, amount: "83.52", currency: "BOB", roleAudience: "client", priceMode: "derived", fxRateUsed: "6.960000",
    }); // base USD 12.00 × 6.96 = 83.52
    assert.deepEqual(await resolveUnitPrice({ variantId, session: null, currency: "BOB", pool: c }), first);

    await addRate(c, "8.000000", "2999-01-02T00:00:00Z");
    const second = await resolveUnitPrice({ variantId, session: null, currency: "BOB", pool: c });
    assert.equal(second.amount, "96.00"); // 12.00 USD × 8.00
    assert.equal(second.fxRateUsed, "8.000000");

    const old = await c.query<{ rate: string }>(`SELECT rate::text AS rate FROM exchange_rates WHERE id = $1`, [r1]);
    assert.equal(old.rows[0].rate, "6.960000");
  });
});

test("derived: cost BOB hacia slot USD divide por la tasa y redondea al centavo (D8)", async (t) => {
  await inTx(t, async (c) => {
    await setStep(c, "0.50");
    const variantId = await seedVariant(c, {
      cost: { amount: "50.0000", currency: "BOB" },
      slots: { price_client_usd_mode: "derived", price_client_usd_margin_pct: "10" },
    });
    await addRate(c, "6.960000", "2999-01-01T00:00:00Z");
    const price = await resolveUnitPrice({ variantId, session: null, currency: "USD", pool: c });
    // 50 / 6.96 × 1.10 = 7.902… → half-up 7.90; el step BOB (0.50) NO aplica a USD.
    assert.equal(price.amount, "7.90");
    assert.equal(price.priceMode, "derived");
    assert.equal(price.fxRateUsed, "6.960000");
  });
});

test("derived USD: half-up a 2 decimales, independiente del step BOB (AC-MR-33)", async (t) => {
  await inTx(t, async (c) => {
    await setStep(c, "0.50");
    const variantId = await seedVariant(c, {
      cost: { amount: "47.3850", currency: "USD" },
      slots: { price_client_usd_mode: "derived", price_client_usd_margin_pct: "0" },
    });
    const price = await resolveUnitPrice({ variantId, session: null, currency: "USD", pool: c });
    // round(47.385, 2) = 47.39 (half-up); con el step BOB daría 47.50.
    assert.equal(price.amount, "47.39");
    assert.equal(price.fxRateUsed, null);
  });
});

test("derived USD: half-up hacia abajo por debajo del costo falla cerrado (D8/AC-MR-33)", async (t) => {
  await inTx(t, async (c) => {
    await setStep(c, "0.50");
    const variantId = await seedVariant(c, {
      cost: { amount: "47.3840", currency: "USD" },
      slots: { price_client_usd_mode: "derived", price_client_usd_margin_pct: "0" },
    });
    // round(47.384, 2) = 47.38 < costo: la guarda de piso lo rechaza, no se compensa con el step.
    await rejectsWithCode(
      resolveUnitPrice({ variantId, session: null, currency: "USD", pool: c }),
      PRICE_BELOW_COST,
    );
  });
});

test("derived: costo y venta en USD no necesitan tasa y fxRateUsed es null", async (t) => {
  await inTx(t, async (c) => {
    await setStep(c, "0.50");
    // Tasa publicada a propósito: si needsFx se fuerza a true, fxRateUsed dejaría de ser null.
    await clearRates(c);
    await addRate(c, "6.960000", "2026-01-01T00:00:00Z");
    const variantId = await seedVariant(c, {
      cost: { amount: "100.0000", currency: "USD" },
      slots: { price_reseller_usd_mode: "derived", price_reseller_usd_margin_pct: "12.5" },
    });
    const price = await resolveUnitPrice({ variantId, session: reseller, currency: "USD", pool: c });
    assert.equal(price.amount, "112.50");
    assert.equal(price.fxRateUsed, null);
    assert.equal(price.roleAudience, "reseller");
  });
});

test("derived: margen distinto por audiencia; reseller derivado ≠ client", async (t) => {
  await inTx(t, async (c) => {
    await setStep(c, "0.50");
    const variantId = await seedVariant(c, {
      cost: { amount: "100.0000", currency: "USD" },
      slots: {
        price_client_usd_mode: "derived", price_client_usd_margin_pct: "30",
        price_reseller_usd_mode: "derived", price_reseller_usd_margin_pct: "10",
      },
    });
    assert.equal((await resolveUnitPrice({ variantId, session: null, currency: "USD", pool: c })).amount, "130.00");
    assert.equal((await resolveUnitPrice({ variantId, session: reseller, currency: "USD", pool: c })).amount, "110.00");
  });
});

test("derived: price_rounding_step legado no afecta la vista Bs (regla única half-up)", async (t) => {
  await inTx(t, async (c) => {
    await addRate(c, "6.960000", "2999-01-01T00:00:00Z");
    const variantId = await seedVariant(c, {
      cost: { amount: "10.0000", currency: "USD" },
      slots: { price_client_usd_mode: "derived", price_client_usd_margin_pct: "5" },
    });
    await setStep(c, "0.50");
    assert.equal((await resolveUnitPrice({ variantId, session: null, currency: "BOB", pool: c })).amount, "73.08");
    await setStep(c, "1.00");
    assert.equal((await resolveUnitPrice({ variantId, session: null, currency: "BOB", pool: c })).amount, "73.08");
  });
});

test("derived sin tasa necesaria → FX_RATE_MISSING; manual con costo en otra moneda también (fail-closed)", async (t) => {
  await inTx(t, async (c) => {
    await clearRates(c);
    const derivedId = await seedVariant(c, {
      cost: { amount: "10.0000", currency: "USD" },
      slots: { price_client_usd_mode: "derived", price_client_usd_margin_pct: "20" },
    });
    await rejectsWithCode(
      resolveUnitPrice({ variantId: derivedId, session: null, currency: "BOB", pool: c }),
      FX_RATE_MISSING,
    );
    const manualId = await seedVariant(c, {
      cost: { amount: "10.0000", currency: "USD" },
      slots: { price_client_usd_amount: "500.00" },
    });
    await rejectsWithCode(
      resolveUnitPrice({ variantId: manualId, session: null, currency: "BOB", pool: c }),
      FX_RATE_MISSING,
    );
  });
});

test("piso de costo: manual USD bajo el costo → PRICE_BELOW_COST; igual al costo pasa", async (t) => {
  await inTx(t, async (c) => {
    const below = await seedVariant(c, {
      cost: { amount: "10.0000", currency: "USD" },
      slots: { price_client_usd_amount: "9.99" },
    });
    await rejectsWithCode(
      resolveUnitPrice({ variantId: below, session: null, currency: "USD", pool: c }),
      PRICE_BELOW_COST,
    );
    const equal = await seedVariant(c, {
      cost: { amount: "10.0000", currency: "USD" },
      slots: { price_client_usd_amount: "10.00" },
    });
    const ok = await resolveUnitPrice({ variantId: equal, session: null, currency: "USD", pool: c });
    assert.equal(ok.amount, "10.00");
    assert.equal(ok.fxRateUsed, null);
  });
});

test("piso de costo en la moneda base y en el slot reseller", async (t) => {
  await inTx(t, async (c) => {
    const variantId = await seedVariant(c, {
      cost: { amount: "100.0000", currency: "USD" },
      slots: { price_client_usd_amount: "100.00", price_reseller_usd_amount: "99.99" },
    });
    assert.equal((await resolveUnitPrice({ variantId, session: null, currency: "USD", pool: c })).amount, "100.00");
    await rejectsWithCode(
      resolveUnitPrice({ variantId, session: reseller, currency: "USD", pool: c }),
      PRICE_BELOW_COST,
    );
  });
});

test("invariante: USD derived half-up a centavos y vista Bs = half-up(USD × tasa), amount decimal parseable", async (t) => {
  await inTx(t, async (c) => {
    await addRate(c, "6.960000", "2999-01-01T00:00:00Z");
    const cases = [
      { cost: "10.0000", currency: "USD", margin: "20", expectedUsd: "12.00", expectedBob: "83.52" },
      { cost: "3.3300", currency: "USD", margin: "0", expectedUsd: "3.33", expectedBob: "23.18" }, // 23.1768 → 23.18
      { cost: "47.3800", currency: "BOB", margin: "0", expectedUsd: "6.81", expectedBob: "47.40" }, // 6.8074 → 6.81
      { cost: "9.9900", currency: "USD", margin: "33.3333", expectedUsd: "13.32", expectedBob: "92.71" },
    ] as const;
    for (const k of cases) {
      await setStep(c, "0.50");
      const variantId = await seedVariant(c, {
        cost: { amount: k.cost, currency: k.currency },
        slots: { price_client_usd_mode: "derived", price_client_usd_margin_pct: k.margin },
      });
      const usd = await resolveUnitPrice({ variantId, session: null, currency: "USD", pool: c });
      assert.equal(usd.amount, k.expectedUsd, JSON.stringify(k));
      assert.match(usd.amount, DECIMAL_RE);

      const bob = await resolveUnitPrice({ variantId, session: null, currency: "BOB", pool: c });
      assert.equal(bob.amount, k.expectedBob, JSON.stringify(k));
      assert.match(bob.amount, DECIMAL_RE);
      const ref = await c.query<{ amount: string }>(
        `SELECT round($1::numeric * 6.96, 2)::text AS amount`,
        [k.expectedUsd],
      );
      assert.equal(bob.amount, ref.rows[0].amount, JSON.stringify(k));
    }
  });
});

test("modo inválido (CHECK retirado dentro de la TX) → PRICE_MODE_INVALID; derived incompleto → VARIANT_PRICE_INCOMPLETE", async (t) => {
  await inTx(t, async (c) => {
    const weird = await seedVariant(c, { slots: { price_client_usd_amount: "10.00" } });
    await c.query(`ALTER TABLE product_variants DROP CONSTRAINT ck_price_base`);
    await c.query(`UPDATE product_variants SET price_base_mode = 'weird' WHERE id = $1`, [weird]);
    await rejectsWithCode(
      resolveUnitPrice({ variantId: weird, session: null, currency: "USD", pool: c }),
      PRICE_MODE_INVALID,
    );

    await c.query(`ALTER TABLE product_variants DROP CONSTRAINT ck_price_markups`);
    const negative = await seedVariant(c, {
      cost: { amount: "10.0000", currency: "USD" },
      slots: { price_client_usd_mode: "derived", price_client_usd_margin_pct: "-1" },
    });
    await rejectsWithCode(
      resolveUnitPrice({ variantId: negative, session: null, currency: "USD", pool: c }),
      PRICE_MODE_INVALID,
    );

    const noCost = await seedVariant(c, {
      slots: { price_client_usd_mode: "derived", price_client_usd_margin_pct: "10" },
    });
    await rejectsWithCode(
      resolveUnitPrice({ variantId: noCost, session: null, currency: "USD", pool: c }),
      VARIANT_PRICE_INCOMPLETE,
    );
    const noMargin = await seedVariant(c, {
      cost: { amount: "10.0000", currency: "USD" },
      slots: { price_client_usd_mode: "derived" },
    });
    // S2: a missing markup is 0.
    assert.equal((await resolveUnitPrice({ variantId: noMargin, session: null, currency: "USD", pool: c })).amount, "10.00");
  });
});

test("variante deshabilitada, borrada, producto oculto o inexistente → VARIANT_NOT_FOUND", async (t) => {
  await inTx(t, async (c) => {
    const slots = { price_client_usd_amount: "10.00" };
    const ids = [
      await seedVariant(c, { slots, isEnabled: false }),
      await seedVariant(c, { slots, variantDeleted: true }),
      await seedVariant(c, { slots, productStatus: "hidden" }),
      "0192f5d0-0000-7000-8000-000000000001",
    ];
    for (const variantId of ids) {
      await rejectsWithCode(resolveUnitPrice({ variantId, session: null, currency: "BOB", pool: c }), VARIANT_NOT_FOUND);
    }
  });
});

test("el resolver no escribe: ninguna fila cambia tras resolver un derivado", async (t) => {
  await inTx(t, async (c) => {
    await addRate(c, "6.960000", "2999-01-01T00:00:00Z");
    const variantId = await seedVariant(c, {
      cost: { amount: "10.0000", currency: "USD" },
      slots: { price_client_usd_mode: "derived", price_client_usd_margin_pct: "20" },
    });
    await resolveUnitPrice({ variantId, session: null, currency: "BOB", pool: c });
    const row = await c.query<{ amount: string | null }>(
      `SELECT price_base_usd::text AS amount FROM product_variants WHERE id = $1`,
      [variantId],
    );
    assert.equal(row.rows[0].amount, null);
  });
});

test("each region and role charges its own markup, alone and in batch", async (t) => {
  await inTx(t, async (c) => {
    const { variantId } = await seedPricedVariant(c);
    const cases = [
      ["bolivia", customer, "110.00"],
      ["bolivia", reseller, "102.00"],
      ["foreign", customer, "120.00"],
      ["foreign", reseller, "105.00"],
    ] as const;
    for (const [region, session, amount] of cases) {
      const single = await resolveUnitPrice({ variantId, session, currency: "USD", region, pool: c });
      assert.equal(single.amount, amount);
      const [batch] = await resolveUnitPricesBatch({ variantIds: [variantId], session, currency: "USD", region, db: c });
      assert.ok(batch.ok);
      assert.equal(batch.price.amount, amount);
    }
  });
});

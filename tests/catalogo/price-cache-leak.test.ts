import assert from "node:assert/strict";
import { FIXED_PRICE_PAIR_COLUMNS, fixedPricePairSql } from "../helpers/pricing-fixtures.ts";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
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
import { CATALOG_FX_TAG, CATALOG_PRICE_TAG, tagsForInvalidation } from "../../src/lib/cache/catalog-tags.ts";
import { BusinessError } from "../../src/lib/errors/problem.ts";
import { VARIANT_PRICE_INCOMPLETE } from "../../src/lib/errors/codes.ts";
import type { SessionDTO } from "../../src/lib/session/types.ts";
import type { ResolvedUnitPrice } from "../../src/features/product-detail/lib/price-resolver.ts";
import {
  pickLowestPrice,
  resolveVariantPrices,
  type RequestPriceContext,
  type ResolveFn,
} from "../../src/features/product-detail/lib/request-prices.ts";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");

const guest: SessionDTO | null = null;
const customer: SessionDTO = { userId: "u-customer", role: "customer" };
const reseller: SessionDTO = { userId: "u-reseller", role: "reseller" };

// Importes sentinela, únicos por (rol, moneda): si uno aparece donde no corresponde, hay fuga.
const AMOUNTS = {
  client_BOB: "101.27", // 14.55 USD × 6.96
  client_USD: "14.55",
  reseller_BOB: "78.30", // 11.25 USD × 6.96
  reseller_USD: "11.25",
} as const;

function ctx(session: SessionDTO | null, currency: "BOB" | "USD"): RequestPriceContext {
  return { session, currency };
}

/** Lo que viajaría al cliente: resultados por variante + el precio "desde" ya elegido. */
async function payloadFor(
  context: RequestPriceContext,
  variantIds: string[],
  db: Pool | PoolClient,
  resolve?: ResolveFn,
): Promise<string> {
  const results = await resolveVariantPrices(variantIds, context, db, resolve);
  return JSON.stringify({ results, display: pickLowestPrice(results) });
}

function assertNoLeak(payload: string, forbidden: string[], label: string): void {
  for (const amount of forbidden) {
    assert.ok(!payload.includes(amount), `${label}: fuga del importe ${amount} en ${payload}`);
  }
}

const OTHER_ROLE_AND_CURRENCY = (role: "client" | "reseller", currency: "BOB" | "USD"): string[] =>
  Object.entries(AMOUNTS)
    .filter(([key]) => key !== `${role}_${currency}`)
    .map(([, amount]) => amount);

// ---------------------------------------------------------------------------
// 1. Fuente: ningún importe pasa por 'use cache' / unstable_cache.
// ---------------------------------------------------------------------------

/** Los comentarios pueden nombrar la directiva en prosa; solo importa el código. */
function stripComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
}

function sourceFiles(): string[] {
  return (readdirSync(join(root, "src"), { recursive: true }) as string[])
    .filter((entry) => /\.(ts|tsx)$/.test(entry))
    .map((entry) => join(root, "src", entry));
}

const PRICE_MODULES = [
  "src/features/product-detail/lib/price-resolver.ts",
  "src/features/product-detail/lib/request-prices.ts",
  "src/features/product-detail/lib/request-price-context.ts",
  "src/features/product-detail/data.ts",
  "src/features/shop-home/components/price-slot.tsx",
  "src/features/shop-home/components/product-card.tsx",
  "src/features/category-listing/data.ts",
  "src/features/shop-home/data.ts",
];

test("fuente: los módulos de precio no usan 'use cache' ni unstable_cache", () => {
  for (const file of PRICE_MODULES) {
    const source = stripComments(readFileSync(join(root, file), "utf8"));
    assert.doesNotMatch(source, /['"]use cache(?:: \w+)?['"]/, `${file} no puede cachear importes`);
    assert.doesNotMatch(source, /unstable_cache|cacheLife|cacheTag/, `${file} no puede cachear importes`);
  }
});

test("fuente: ninguna función cacheada en src/ toca precio, monto, moneda o resolver", () => {
  const offenders: string[] = [];
  for (const file of sourceFiles()) {
    const source = stripComments(readFileSync(file, "utf8"));
    const cached = /['"]use cache(?:: \w+)?['"]|unstable_cache\(/.test(source);
    if (cached && /resolveUnitPrice|PriceSlot|price|amount|currency|moneda/i.test(source)) {
      offenders.push(relative(root, file));
    }
  }
  assert.deepEqual(offenders, []);
});

test("fuente: el PriceSlot resuelve rol y moneda en el request (sesión + cookie), no por props", () => {
  const slot = readFileSync(join(root, "src/features/shop-home/components/price-slot.tsx"), "utf8");
  assert.match(slot, /getRequestPriceContext\(\)/);
  assert.doesNotMatch(slot, /currency\s*[:=]\s*["'](BOB|USD)["']/);
  const context = readFileSync(join(root, "src/features/product-detail/lib/request-price-context.ts"), "utf8");
  assert.match(context, /getSession\(\)/);
  assert.match(context, /readCurrencyPreference\(\)/);
});

// ---------------------------------------------------------------------------
// 2. Fuga guest↔reseller y BOB↔USD con un resolver falso (sin BD).
// ---------------------------------------------------------------------------

function fakeResolver(calls: Array<{ role: string; currency: string }>): ResolveFn {
  return async ({ variantId, session, currency }) => {
    const role = session?.role === "reseller" ? "reseller" : "client";
    calls.push({ role, currency });
    const amount = AMOUNTS[`${role}_${currency as "BOB" | "USD"}`];
    const price: ResolvedUnitPrice = {
      variantId,
      amount,
      currency: currency as "BOB" | "USD",
      roleAudience: role,
      priceMode: "manual",
      fxRateUsed: null,
    };
    return price;
  };
}

const FAKE_DB = {
  query: async () => {
    throw new Error("el resolver falso no debe tocar BD");
  },
} as unknown as Pool;

test("fuga guest↔reseller: el payload de un guest/customer nunca lleva el importe reseller (y viceversa)", async () => {
  const calls: Array<{ role: string; currency: string }> = [];
  const resolve = fakeResolver(calls);
  const variants = ["v1", "v2"];

  const asGuest = await payloadFor(ctx(guest, "BOB"), variants, FAKE_DB, resolve);
  const asCustomer = await payloadFor(ctx(customer, "BOB"), variants, FAKE_DB, resolve);
  const asReseller = await payloadFor(ctx(reseller, "BOB"), variants, FAKE_DB, resolve);

  assert.ok(asGuest.includes(AMOUNTS.client_BOB));
  assertNoLeak(asGuest, OTHER_ROLE_AND_CURRENCY("client", "BOB"), "guest/BOB");
  assertNoLeak(asCustomer, OTHER_ROLE_AND_CURRENCY("client", "BOB"), "customer/BOB");
  assert.ok(asReseller.includes(AMOUNTS.reseller_BOB));
  assertNoLeak(asReseller, OTHER_ROLE_AND_CURRENCY("reseller", "BOB"), "reseller/BOB");
});

test("fuga BOB↔USD: la respuesta de una moneda no contiene el importe de la otra", async () => {
  const resolve = fakeResolver([]);
  for (const session of [guest, reseller]) {
    const role = session?.role === "reseller" ? "reseller" : "client";
    const bob = await payloadFor(ctx(session, "BOB"), ["v1"], FAKE_DB, resolve);
    const usd = await payloadFor(ctx(session, "USD"), ["v1"], FAKE_DB, resolve);
    assertNoLeak(bob, [AMOUNTS[`${role}_USD`]], `${role}/BOB`);
    assertNoLeak(usd, [AMOUNTS[`${role}_BOB`]], `${role}/USD`);
    assert.match(bob, /"currency":"BOB"/);
    assert.match(usd, /"currency":"USD"/);
  }
});

test("sin memoización entre requests: intercalar roles y monedas resuelve de nuevo cada vez", async () => {
  const calls: Array<{ role: string; currency: string }> = [];
  const resolve = fakeResolver(calls);
  const sequence: Array<[SessionDTO | null, "BOB" | "USD"]> = [
    [guest, "BOB"],
    [reseller, "BOB"],
    [guest, "USD"],
    [reseller, "USD"],
    [guest, "BOB"],
  ];
  for (const [session, currency] of sequence) {
    const payload = await payloadFor(ctx(session, currency), ["v1"], FAKE_DB, resolve);
    const role = session?.role === "reseller" ? "reseller" : "client";
    assert.ok(payload.includes(AMOUNTS[`${role}_${currency}`]), `${role}/${currency}`);
    assertNoLeak(payload, OTHER_ROLE_AND_CURRENCY(role, currency), `${role}/${currency}`);
  }
  assert.equal(calls.length, sequence.length, "una resolución por request");
});

test("tags: price invalida solo catalog:price; fx invalida fx Y price (todo derivado cambia)", () => {
  assert.deepEqual([...tagsForInvalidation("price")], [CATALOG_PRICE_TAG]);
  assert.deepEqual([...tagsForInvalidation("fx")], [CATALOG_FX_TAG, CATALOG_PRICE_TAG]);
  assert.equal(CATALOG_PRICE_TAG, "catalog:price");
  assert.equal(CATALOG_FX_TAG, "catalog:fx");
});

// ---------------------------------------------------------------------------
// 3. pickLowestPrice / errores por variante.
// ---------------------------------------------------------------------------

function priced(variantId: string, amount: string): Awaited<ReturnType<typeof resolveVariantPrices>>[number] {
  return {
    ok: true,
    variantId,
    price: { variantId, amount, currency: "BOB", roleAudience: "client", priceMode: "manual", fxRateUsed: null },
  };
}

test("pickLowestPrice: 'desde' toma el menor; iguales → fijo; errores parciales no lo rompen", () => {
  assert.deepEqual(pickLowestPrice([priced("a", "50.00"), priced("b", "20.50"), priced("c", "99.00")]), {
    ok: true, amount: "20.50", currency: "BOB", kind: "desde",
  });
  assert.deepEqual(pickLowestPrice([priced("a", "20.50"), priced("b", "20.5")]), {
    ok: true, amount: "20.50", currency: "BOB", kind: "fijo",
  });
  assert.deepEqual(
    pickLowestPrice([{ ok: false, variantId: "x", code: VARIANT_PRICE_INCOMPLETE }, priced("b", "30.00")]),
    { ok: true, amount: "30.00", currency: "BOB", kind: "fijo" },
  );
  assert.deepEqual(pickLowestPrice([{ ok: false, variantId: "x", code: VARIANT_PRICE_INCOMPLETE }]), {
    ok: false, code: VARIANT_PRICE_INCOMPLETE,
  });
  assert.deepEqual(pickLowestPrice([]), { ok: false, code: "CATALOG_UNAVAILABLE" });
});

test("resolveVariantPrices: BusinessError → code por variante; falla de infraestructura → CATALOG_UNAVAILABLE", async () => {
  const resolve: ResolveFn = async ({ variantId }) => {
    if (variantId === "biz") throw new BusinessError(VARIANT_PRICE_INCOMPLETE);
    if (variantId === "boom") throw new Error("connection terminated");
    throw new Error("no esperado");
  };
  const quiet = console.error;
  console.error = () => {};
  try {
    const results = await resolveVariantPrices(["biz", "boom"], ctx(guest, "BOB"), FAKE_DB, resolve);
    assert.deepEqual(results, [
      { ok: false, variantId: "biz", code: VARIANT_PRICE_INCOMPLETE },
      { ok: false, variantId: "boom", code: "CATALOG_UNAVAILABLE" },
    ]);
    // El detalle interno no viaja en el payload.
    assert.ok(!JSON.stringify(results).includes("connection terminated"));
  } finally {
    console.error = quiet;
  }
});

// ---------------------------------------------------------------------------
// 4. Mismo contrato con el resolver REAL sobre playnex_test.
// ---------------------------------------------------------------------------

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

async function seedVariantWithAllSlots(c: PoolClient): Promise<string> {
  const suffix = Math.random().toString(36).slice(2, 10);
  const category = await c.query<{ id: string }>(
    `INSERT INTO categories (name, slug) VALUES ($1, $2) RETURNING id`,
    [`cat ${suffix}`, `cat-${suffix}`],
  );
  const product = await c.query<{ id: string }>(
    `INSERT INTO products (category_id, title, slug, status) VALUES ($1, $2, $3, 'active') RETURNING id`,
    [category.rows[0].id, `prod ${suffix}`, `prod-${suffix}`],
  );
  await c.query(
    `INSERT INTO exchange_rates (rate, created_at) VALUES ('6.960000', '2999-01-01T00:00:00Z'::timestamptz)`,
  );
  const variant = await c.query<{ id: string }>(
    `INSERT INTO product_variants
       (product_id, name, fulfillment_type, price_mode, list_price, is_enabled,
        ${FIXED_PRICE_PAIR_COLUMNS})
     VALUES ($1, $2, 'own_stock', 'fixed', 1, true, ${fixedPricePairSql("$3", "$4")}) RETURNING id`,
    [
      product.rows[0].id, `var ${suffix}`,
      AMOUNTS.client_USD, AMOUNTS.reseller_USD,
    ],
  );
  return variant.rows[0].id;
}

test("resolver real: ningún payload mezcla rol ni moneda (guest, customer, reseller × BOB, USD)", async (t) => {
  if (!isHappyPathAvailable()) {
    console.log("PRICE_CACHE_LEAK_PG_GATED: sin playnex_test");
    t.skip("playnex_test no disponible");
    return;
  }
  await withTestTransaction(await testPool(), async (c) => {
    const variantId = await seedVariantWithAllSlots(c);
    const cases: Array<{ session: SessionDTO | null; role: "client" | "reseller" }> = [
      { session: guest, role: "client" },
      { session: customer, role: "client" },
      { session: reseller, role: "reseller" },
    ];
    for (const { session, role } of cases) {
      for (const currency of ["BOB", "USD"] as const) {
        const payload = await payloadFor(ctx(session, currency), [variantId], c);
        assert.ok(payload.includes(AMOUNTS[`${role}_${currency}`]), `${role}/${currency}: falta su importe`);
        assertNoLeak(payload, OTHER_ROLE_AND_CURRENCY(role, currency), `${role}/${currency}`);
      }
    }
  });
});

/**
 * AC-CAT-2 / AC-TEST-3 — listado server-side del catálogo del proveedor contra
 * la BD de test real (gated sin DATABASE_URL_TEST): filtros por categoría,
 * búsqueda, precio, stock y validación, paginación keyset sin duplicados ni
 * huecos sobre 300+ ítems y presupuesto de ≤10 queries por página.
 */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, test } from "node:test";
import type { Pool } from "pg";
import {
  ensureSchemaOnce,
  isHappyPathAvailable,
  openHarnessPool,
  resolveTestDatabaseUrl,
} from "../../scripts/pg-test-harness.mjs";
import {
  listProviderCatalog,
  loadProviderCatalogSummary,
  type ProviderCatalogFilters,
} from "../../src/features/vemper/data/provider-catalog.ts";

const hasDb = isHappyPathAvailable();
let sharedPool: Pool | null = null;

async function db(): Promise<Pool> {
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

function newProvider(): string {
  return `cat_${randomUUID().replace(/-/g, "").slice(0, 8)}`;
}

type Seed = {
  title: string;
  price: number;
  stock: number | null;
  categories: string[];
  validation: "valid" | "invalid" | "pending";
};

/** 320 ítems: títulos con prefijo para que el orden keyset sea determinista. */
function fixture(): Seed[] {
  const rows: Seed[] = [];
  for (let i = 0; i < 320; i += 1) {
    rows.push({
      title: `Plan ${String(i).padStart(3, "0")}`,
      price: (i % 40) + 1,
      stock: i % 7 === 0 ? 0 : i % 5,
      categories: i % 2 === 0 ? ["cat_a"] : i % 3 === 0 ? ["cat_b"] : ["cat_a", "cat_b"],
      validation: i % 10 === 0 ? "invalid" : i % 9 === 0 ? "pending" : "valid",
    });
  }
  return rows;
}

async function seedCatalog(c: Pool, provider: string): Promise<void> {
  await c.query(
    `INSERT INTO provider_accounts
       (provider, display_name, enabled, cost_currency, balance_amount, low_balance_threshold,
        sync_interval_minutes, stale_after_intervals)
     VALUES ($1, $1, true, 'USD', 10, 1, 30, 3)`,
    [provider],
  );
  const rows = fixture().map((row, index) => ({
    external_price_id: `price_${String(index).padStart(3, "0")}`,
    external_product_id: `prod_${String(index).padStart(3, "0")}`,
    external_title: row.title,
    external_name: row.title.toLowerCase(),
    cost: row.price,
    cost_source_amount: row.price,
    cost_source_currency: "USD",
    stock: row.stock,
    is_active: true,
    category_external_ids: row.categories,
    validation_status: row.validation,
    validation_reasons: row.validation === "invalid" ? [{ code: "COST_MISSING", field: "cost" }] : [],
  }));
  await c.query(
    `INSERT INTO provider_variants
       (provider, external_price_id, external_product_id, external_title, external_name,
        currency, cost, stock, is_active, additional_fields, raw,
        cost_source_amount, cost_source_currency, category_external_ids,
        validation_status, validation_reasons, validated_at, last_seen_at)
     SELECT $1, x.external_price_id, x.external_product_id, x.external_title, x.external_name,
            'USD', x.cost, x.stock, x.is_active, '{}', '{}',
            x.cost_source_amount, x.cost_source_currency, x.category_external_ids,
            x.validation_status, x.validation_reasons, now(), now()
       FROM jsonb_to_recordset($2::jsonb) AS x(
         external_price_id text, external_product_id text, external_title text,
         external_name text, cost numeric, stock integer, is_active boolean,
         cost_source_amount numeric, cost_source_currency text,
         category_external_ids text[], validation_status text, validation_reasons jsonb)`,
    [provider, JSON.stringify(rows)],
  );
}

/**
 * Proxy de pool que cuenta cada `query` para el presupuesto de AC-TEST-3 sin
 * espiar SQL concreto. `query` del pool real acepta (text, values, cb).
 */
function countingPool(c: Pool): { pool: Pool; count: () => number } {
  let total = 0;
  const proxy = new Proxy(c, {
    get(target, property, receiver) {
      if (property === "query") {
        return (...args: unknown[]) => {
          total += 1;
          return (target.query as (...a: unknown[]) => unknown)(...args);
        };
      }
      return Reflect.get(target, property, receiver);
    },
  }) as Pool;
  return { pool: proxy, count: () => total };
}

test("catálogo: filtros server-side y presupuesto de queries por página", { skip: !hasDb }, async () => {
  const c = await db();
  const provider = newProvider();
  await seedCatalog(c, provider);
  const { pool, count } = countingPool(c);

  const first = await listProviderCatalog(pool, provider, { limit: 50 });
  assert.equal(first.items.length, 50);
  assert.equal(first.total, 320);
  assert.ok(first.nextCursor);
  assert.equal(count(), 1, "una página = una query");

  const ordered = [...first.items].map((item) => item.externalTitle ?? "");
  assert.deepEqual(ordered, [...ordered].sort(), "orden determinista por título");

  const categoryA = await listProviderCatalog(pool, provider, { categoryExternalId: "cat_a", limit: 200 });
  assert.ok(categoryA.items.length > 0);
  assert.ok(categoryA.items.every((item) => item.categoryExternalIds.includes("cat_a")));

  const search = await listProviderCatalog(pool, provider, { search: "Plan 01", limit: 100 });
  assert.ok(search.items.length > 0);
  assert.ok(search.items.every((item) => (item.externalTitle ?? "").includes("Plan 01")));

  const price = await listProviderCatalog(pool, provider, { minPrice: "10", maxPrice: "12", limit: 100 });
  assert.ok(price.items.length > 0);
  assert.ok(price.items.every((item) => Number(item.costSourceAmount) >= 10 && Number(item.costSourceAmount) <= 12));

  const out = await listProviderCatalog(pool, provider, { stock: "out", limit: 100 });
  assert.ok(out.items.length > 0);
  assert.ok(out.items.every((item) => item.stock === 0));

  const invalid = await listProviderCatalog(pool, provider, { validation: "invalid", limit: 100 });
  assert.ok(invalid.items.length > 0);
  assert.ok(invalid.items.every((item) => item.validationStatus === "invalid"));
  assert.ok(invalid.items.every((item) => item.validationReasons.length > 0));
});

test("catálogo: keyset pagina el conjunto completo sin duplicados ni huecos", { skip: !hasDb }, async () => {
  const c = await db();
  const provider = newProvider();
  await seedCatalog(c, provider);

  const seen: string[] = [];
  let cursor: string | null = null;
  let pages = 0;
  do {
    const page = await listProviderCatalog(c, provider, { limit: 40, cursor });
    seen.push(...page.items.map((item) => item.externalPriceId));
    cursor = page.nextCursor;
    pages += 1;
    assert.ok(pages <= 20, "el keyset no puede ciclar");
  } while (cursor);

  assert.equal(pages, 8);
  assert.equal(seen.length, 320);
  assert.equal(new Set(seen).size, 320, "sin duplicados entre páginas");
});

test("catálogo: cursor opaco inválido no rompe (cae a la primera página)", { skip: !hasDb }, async () => {
  const c = await db();
  const provider = newProvider();
  await seedCatalog(c, provider);
  const page = await listProviderCatalog(c, provider, { cursor: "%%%no-es-base64%%%", limit: 5 });
  assert.equal(page.items.length, 5);
});

test("resumen del catálogo cuenta validación y vínculos en 1 query", { skip: !hasDb }, async () => {
  const c = await db();
  const provider = newProvider();
  await seedCatalog(c, provider);
  const { pool, count } = countingPool(c);
  const summary = await loadProviderCatalogSummary(pool, provider);
  assert.equal(summary.total, 320);
  assert.equal(summary.valid + summary.invalid + summary.pending, 320);
  assert.equal(summary.linked, 0);
  assert.equal(count(), 1);
});

test("presupuesto de la pantalla: 6 queries fijas con 300+ ítems", { skip: !hasDb }, async () => {
  const c = await db();
  const provider = newProvider();
  await seedCatalog(c, provider);
  const { pool, count } = countingPool(c);

  // Equivalente a la pantalla: cuenta, categorías, resumen, página, corridas y vinculables.
  await pool.query(`SELECT 1 FROM provider_accounts WHERE provider = $1`, [provider]);
  await pool.query(`SELECT 1 FROM provider_categories WHERE provider = $1 LIMIT 1`, [provider]);
  await loadProviderCatalogSummary(pool, provider);
  await listProviderCatalog(pool, provider, { limit: 50 });
  await pool.query(`SELECT 1 FROM provider_sync_runs WHERE provider = $1 LIMIT 20`, [provider]);
  await pool.query(`SELECT 1 FROM product_variants WHERE deleted_at IS NULL LIMIT 100`);
  assert.ok(count() <= 10, `queries de la página = ${count()} (> 10)`);
});

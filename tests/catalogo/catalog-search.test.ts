/**
 * Búsqueda del catálogo y sugerencias del header (S9/S10):
 * - `parseSearchQuery` (sanitizado puro, sin BD).
 * - `queryCatalogPage` con `q` y `queryCatalogSearch` Top 5 contra PG real.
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
  CATALOG_SEARCH_SUGGESTIONS,
  parseSearchQuery,
  queryCatalogPage,
  queryCatalogSearch,
} from "../../src/features/category-listing/lib/catalog-queries.ts";

const available = isHappyPathAvailable();
let sharedPool: Pool | null = null;

async function testPool(): Promise<Pool> {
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

async function inTx(t: { skip: (reason?: string) => void }, fn: (c: PoolClient) => Promise<void>): Promise<void> {
  if (!available) {
    t.skip("playnex_test no disponible");
    return;
  }
  await withTestTransaction(await testPool(), fn);
}

let counter = 0;
const uniq = (): string => `${Date.now().toString(36)}${(counter++).toString(36)}${Math.random().toString(36).slice(2, 6)}`;

async function seedActiveProduct(
  c: PoolClient,
  input: { title: string; slug?: string; description?: string | null },
): Promise<{ id: string; slug: string }> {
  const slug = input.slug ?? `search-${uniq()}`;
  const product = await c.query<{ id: string }>(
    `INSERT INTO products (title, slug, description, status)
     VALUES ($1, $2, $3, 'active') RETURNING id`,
    [input.title, slug, input.description ?? null],
  );
  await c.query(
    `INSERT INTO product_variants (product_id, name, fulfillment_type, price_mode, list_price, is_enabled)
     VALUES ($1, 'Estándar', 'manual_chat', 'fixed', 10, true)`,
    [product.rows[0].id],
  );
  return { id: product.rows[0].id, slug };
}

test("parseSearchQuery: recorta, colapsa espacios, mínimo 2 y tope 80", () => {
  assert.equal(parseSearchQuery(undefined), null);
  assert.equal(parseSearchQuery(""), null);
  assert.equal(parseSearchQuery(" a "), null);
  assert.equal(parseSearchQuery("ab"), "ab");
  assert.equal(parseSearchQuery("  gift   card  "), "gift card");
  assert.equal(parseSearchQuery("x".repeat(120))?.length, 80);
  assert.equal(parseSearchQuery(["streaming", "otro"]), "streaming");
});

test("queryCatalogPage con q filtra por título/descripción y escapa wildcards", async (t) => {
  await inTx(t, async (c) => {
    const marker = uniq();
    const byTitle = await seedActiveProduct(c, { title: `Gift Card ${marker}` });
    const byDescription = await seedActiveProduct(c, {
      title: `Otro ${uniq()}`,
      description: `Incluye bono ${marker}`,
    });
    await seedActiveProduct(c, { title: `Ajeno ${uniq()}` });

    const page = await queryCatalogPage(c, {
      page: 1,
      pageSize: 500,
      q: marker,
      cloudName: undefined,
    });
    const slugs = new Set(page.items.map((item) => item.slug));
    assert.ok(slugs.has(byTitle.slug), "título");
    assert.ok(slugs.has(byDescription.slug), "descripción");
    assert.equal(page.total, 2);

    // `%` literal no actúa como wildcard.
    const literal = await queryCatalogPage(c, {
      page: 1,
      pageSize: 500,
      q: "%%",
      cloudName: undefined,
    });
    assert.equal(literal.total, 0);
  });
});

test("queryCatalogSearch: top 5 ordenado por match de título y forma pública", async (t) => {
  await inTx(t, async (c) => {
    const term = `zonamovie${uniq()}`;
    const exact = await seedActiveProduct(c, { title: term });
    const starts = await seedActiveProduct(c, { title: `${term} plus` });
    for (let i = 0; i < 7; i += 1) {
      await seedActiveProduct(c, { title: `Extra ${term} ${i}` });
    }
    const result = await queryCatalogSearch(c, { q: term, cloudName: undefined });
    assert.equal(result.items.length, CATALOG_SEARCH_SUGGESTIONS);
    assert.equal(result.items[0]?.slug, exact.slug, "coincidencia exacta primero");
    assert.ok(result.items.some((item) => item.slug === starts.slug), "prefijo presente");
    const first = result.items[0];
    assert.deepEqual(Object.keys(first).sort(), [
      "categoryName",
      "id",
      "imageAlt",
      "imageSrc",
      "isAvailable",
      "name",
      "slug",
    ]);
    assert.ok(result.total >= 9);
  });
});

test("queryCatalogSearch: oculta productos no elegibles", async (t) => {
  await inTx(t, async (c) => {
    const term = `oculto${uniq()}`;
    const visible = await seedActiveProduct(c, { title: term });
    const hidden = await c.query<{ id: string }>(
      `INSERT INTO products (title, slug, description, status)
       VALUES ($1, $2, null, 'hidden') RETURNING id`,
      [`${term} hidden`, `hidden-${term}-${uniq()}`],
    );
    await c.query(
      `INSERT INTO product_variants (product_id, name, fulfillment_type, price_mode, list_price, is_enabled)
       VALUES ($1, 'Estándar', 'manual_chat', 'fixed', 10, true)`,
      [hidden.rows[0].id],
    );
    const result = await queryCatalogSearch(c, { q: term, cloudName: undefined });
    const slugs = result.items.map((item) => item.slug);
    assert.ok(slugs.includes(visible.slug));
    assert.equal(result.items.length, 1);
  });
});

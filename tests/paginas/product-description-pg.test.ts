import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { after, test } from "node:test";
import type { Pool, PoolClient } from "pg";
import {
  ensureSchemaOnce,
  isHappyPathAvailable,
  openHarnessPool,
  resolveTestDatabaseUrl,
  withTestTransaction,
} from "../../scripts/pg-test-harness.mjs";
import { catalogCommands } from "../../src/features/admin/data/catalog-admin-commands.ts";
import type { ActionResult, AdminDeps } from "../../src/features/admin/data/admin-mutation.ts";
import { queryCatalogPage } from "../../src/features/category-listing/lib/catalog-queries.ts";
import type { Queryable } from "../../src/lib/db/queryable.ts";
import { resetRateLimit } from "../../src/lib/rate-limit/memory-rate-limit.ts";
import type { SessionDTO } from "../../src/lib/session/types.ts";

const CATALOG = readFileSync("src/features/category-listing/lib/catalog-queries.ts", "utf8");
const HOME_DATA = readFileSync("src/features/shop-home/data.ts", "utf8");
const VEMPER = readFileSync("src/features/vemper/data/provider-catalog.ts", "utf8");

const CARD_KEYS = [
  "categoryName", "categorySlug", "description", "id", "imageAlt", "imageHeight",
  "imageSrc", "imageWidth", "isAvailable", "name", "slug", "variantIds",
];

test("U-23 estático: listing/home/import Vemper no leen description_html", () => {
  assert.equal(CATALOG.includes("description_html"), false);
  assert.match(CATALOG, /description: excerpt\(row\.description\)/);
  assert.equal(HOME_DATA.includes("description_html"), false);
  assert.equal(VEMPER.includes("description_html"), false);
});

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

function savepointPool(c: PoolClient): AdminDeps["pool"] {
  const wrapper = {
    query: (text: string, params?: unknown[]) => {
      if (text === "BEGIN") return c.query("SAVEPOINT admin_mutation");
      if (text === "COMMIT") return c.query("RELEASE SAVEPOINT admin_mutation");
      if (text === "ROLLBACK") return c.query("ROLLBACK TO SAVEPOINT admin_mutation");
      return c.query(text, params);
    },
    release: () => {},
  };
  return {
    connect: async () => wrapper,
    query: (text: string, params?: unknown[]) => c.query(text, params),
  } as unknown as AdminDeps["pool"];
}

test("U-23/AC-PG-04/14 PG real: contrato de listing intacto y update HTML deriva plano", async (t) => {
  if (!isHappyPathAvailable()) {
    t.skip("PG no disponible");
    return;
  }
  await withTestTransaction(await testPool(), async (c) => {
    const suffix = randomUUID().slice(0, 8);
    const cat = await c.query<{ id: string }>(
      `INSERT INTO categories (slug, name, status) VALUES ($1, 'Cat', 'active') RETURNING id`,
      [`cat-pg-${suffix}`],
    );
    const product = await c.query<{ id: string; slug: string }>(
      `INSERT INTO products (category_id, title, slug, description, description_html, status)
       VALUES ($1, 'Producto', $2, 'Plano Vemper', '<p onclick="SENTINEL">Legacy</p>', 'active')
       RETURNING id, slug`,
      [cat.rows[0]!.id, `prod-pg-${suffix}`],
    );
    const productId = product.rows[0]!.id;
    const productSlug = product.rows[0]!.slug;
    await c.query(
      `INSERT INTO product_variants
         (product_id, name, fulfillment_type, price_mode, list_price, is_enabled)
       VALUES ($1, 'V', 'manual_chat', 'fixed', 1, true)`,
      [productId],
    );

    const db = c as unknown as Queryable;
    const page = await queryCatalogPage(db, {
      page: 1,
      categorySlug: `cat-pg-${suffix}`,
      cloudName: undefined,
    });
    assert.equal(page.items.length, 1);
    const card = page.items[0]!;
    assert.deepEqual(Object.keys(card).sort(), CARD_KEYS);
    assert.equal(card.description, "Plano Vemper");
    assert.equal("descriptionHtml" in card, false);
    assert.equal(JSON.stringify(card).includes("SENTINEL"), false);

    const admin = await c.query<{ id: string }>(
      `INSERT INTO users (email, password_hash, role) VALUES ($1, 'x', 'admin') RETURNING id`,
      [`admin-${suffix}@test.local`],
    );
    const adminId = admin.rows[0]!.id;
    resetRateLimit(`admin:mutation:${adminId}`);
    const session: SessionDTO = { userId: adminId, role: "admin" };
    const deps: AdminDeps = {
      getSession: async () => session,
      getIp: async () => "203.0.113.7",
      pool: savepointPool(c),
      invalidate: () => {},
      securitySink: () => {},
    };
    const result: ActionResult<unknown> = await catalogCommands(deps).updateProduct({
      id: productId,
      descriptionHtml: "<b>Hola</b>",
    });
    assert.equal(result.ok, true, JSON.stringify(result));

    const row = await c.query<{ description: string; description_html: string }>(
      `SELECT description, description_html FROM products WHERE id = $1`,
      [productId],
    );
    assert.equal(row.rows[0]!.description_html, "<b>Hola</b>");
    assert.equal(row.rows[0]!.description, "Hola");

    const after = await queryCatalogPage(db, {
      page: 1,
      categorySlug: `cat-pg-${suffix}`,
      cloudName: undefined,
    });
    const updatedCard = after.items.find((item) => item.slug === productSlug);
    assert.ok(updatedCard);
    assert.deepEqual(Object.keys(updatedCard).sort(), CARD_KEYS);
    assert.equal(updatedCard.description, "Hola");
  });
});

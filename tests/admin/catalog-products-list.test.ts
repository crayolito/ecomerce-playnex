/**
 * T2 — listado real de `/admin/productos` (AC-PROD-01/02/11).
 * Nivel 3: PG real, cada test en una TX con ROLLBACK.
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
import { catalogCommands } from "../../src/features/admin/data/catalog-admin-commands.ts";
import type { CategoryRowDTO } from "../../src/features/admin/data/catalog-admin-ops.ts";
import type { AdminDeps } from "../../src/features/admin/data/admin-mutation.ts";
import { ERROR_HTTP_STATUS } from "../../src/lib/errors/codes.ts";
import type { SessionDTO } from "../../src/lib/session/types.ts";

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

function depsFor(client: PoolClient, session: SessionDTO | null): AdminDeps {
  return {
    getSession: async () => session,
    getIp: async () => "203.0.113.7",
    pool: { query: (text: string, params?: unknown[]) => client.query(text, params) } as AdminDeps["pool"],
    invalidate: () => {},
    securitySink: () => {},
  };
}

async function seedAdmin(c: PoolClient): Promise<SessionDTO> {
  const userId = randomUUID();
  await c.query(`INSERT INTO users (id, email, password_hash, role) VALUES ($1, $2, 'x', 'admin')`, [
    userId,
    `admin-${userId}@test.local`,
  ]);
  return { userId, role: "admin" };
}

async function seedCategory(c: PoolClient, deleted = false): Promise<string> {
  const id = randomUUID();
  await c.query(`INSERT INTO categories (id, name, slug, deleted_at) VALUES ($1, $2, $3, $4::timestamptz)`, [
    id,
    `Cat ${id.slice(0, 8)}`,
    `cat-${id}`,
    deleted ? new Date().toISOString() : null,
  ]);
  return id;
}

type SeedProduct = {
  title: string;
  slug: string;
  status?: "active" | "hidden";
  categoryId?: string | null;
  position?: number;
  isFeatured?: boolean;
};

async function seedProduct(c: PoolClient, input: SeedProduct): Promise<string> {
  const id = randomUUID();
  await c.query(
    `INSERT INTO products (id, category_id, title, slug, status, position, is_featured, description)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
    [
      id,
      input.categoryId ?? null,
      input.title,
      input.slug,
      input.status ?? "hidden",
      input.position ?? 0,
      input.isFeatured ?? false,
      `desc ${id.slice(0, 8)}`,
    ],
  );
  return id;
}

async function seedVariant(c: PoolClient, productId: string, deleted = false): Promise<void> {
  const id = randomUUID();
  await c.query(
    `INSERT INTO product_variants
       (id, product_id, name, fulfillment_type, price_mode, list_price, is_enabled, deleted_at)
     VALUES ($1, $2, $3, 'own_stock', 'fixed', '10.00', true, $4::timestamptz)`,
    [id, productId, `Var ${id.slice(0, 8)}`, deleted ? new Date().toISOString() : null],
  );
}

async function seedCover(c: PoolClient, productId: string): Promise<void> {
  await c.query(
    `INSERT INTO product_images (product_id, public_id, version, is_cover)
     VALUES ($1, $2, 7, true)`,
    [productId, `products/${randomUUID()}`],
  );
}

test("lista productos con categoría, variantes vivas y DTO sin precio", { skip: !available }, async () => {
  const savedCloudName = process.env.CLOUDINARY_CLOUD_NAME;
  delete process.env.CLOUDINARY_CLOUD_NAME;
  try {
    const pool = await testPool();
    await withTestTransaction(pool, async (c) => {
      const admin = await seedAdmin(c);
      const categoryId = await seedCategory(c);
      const token = randomUUID().slice(0, 8);
      const productId = await seedProduct(c, {
        title: `Producto ${token}`,
        slug: `producto-${token}`,
        status: "active",
        categoryId,
        position: 3,
        isFeatured: true,
      });
      await seedVariant(c, productId);
      await seedVariant(c, productId, true);
      await seedCover(c, productId);

      const result = await catalogCommands(depsFor(c, admin)).listProducts({ q: token });
      assert.equal(result.ok, true);
      if (!result.ok) return;
      const item = result.data.items.find((row) => row.id === productId);
      assert.ok(item, "el producto sembrado tiene que aparecer");
      assert.equal(item.title, `Producto ${token}`);
      assert.equal(item.slug, `producto-${token}`);
      assert.equal(item.status, "active");
      assert.equal(item.categoryId, categoryId);
      assert.equal(item.categoryName, (await c.query<{ name: string }>(`SELECT name FROM categories WHERE id = $1`, [categoryId])).rows[0].name);
      assert.equal(item.isFeatured, true);
      assert.equal(item.position, 3);
      assert.equal(item.variantCount, 1, "solo cuentan variantes no borradas");
      assert.equal(item.coverSrc, null, "sin CLOUDINARY_CLOUD_NAME no se inventa URL");
      assert.ok(!("listPrice" in item) && !("price" in item), "el DTO no expone precio");
      assert.ok(!Number.isNaN(Date.parse(item.updatedAt)));
      assert.ok(result.data.total >= 1);
    });
  } finally {
    if (savedCloudName === undefined) delete process.env.CLOUDINARY_CLOUD_NAME;
    else process.env.CLOUDINARY_CLOUD_NAME = savedCloudName;
  }
});

test("filtros q/status/category se combinan y el total refleja el filtro", { skip: !available }, async () => {
  const pool = await testPool();
  await withTestTransaction(pool, async (c) => {
    const admin = await seedAdmin(c);
    const categoryA = await seedCategory(c);
    const categoryB = await seedCategory(c);
    const token = randomUUID().slice(0, 8);
    const active = await seedProduct(c, {
      title: `Combo ${token} a`,
      slug: `combo-${token}-a`,
      status: "active",
      categoryId: categoryA,
    });
    const hidden = await seedProduct(c, {
      title: `Combo ${token} b`,
      slug: `combo-${token}-b`,
      status: "hidden",
      categoryId: categoryA,
    });
    await seedProduct(c, {
      title: `Combo ${token} c`,
      slug: `combo-${token}-c`,
      status: "active",
      categoryId: categoryB,
    });

    const commands = catalogCommands(depsFor(c, admin));
    const onlyActive = await commands.listProducts({ q: token, status: "active", category: categoryA });
    assert.equal(onlyActive.ok, true);
    if (!onlyActive.ok) return;
    assert.deepEqual(onlyActive.data.items.map((row) => row.id), [active]);
    assert.equal(onlyActive.data.total, 1);

    const onlyHidden = await commands.listProducts({ q: token, status: "hidden", category: categoryA });
    assert.equal(onlyHidden.ok, true);
    if (!onlyHidden.ok) return;
    assert.deepEqual(onlyHidden.data.items.map((row) => row.id), [hidden]);
  });
});

test("q trata % y _ como texto literal, nunca comodines", { skip: !available }, async () => {
  const pool = await testPool();
  await withTestTransaction(pool, async (c) => {
    const admin = await seedAdmin(c);
    const token = randomUUID().slice(0, 8);
    const literal = await seedProduct(c, { title: `Zz ${token} 100%`, slug: `zz-${token}-100pct` });
    await seedProduct(c, { title: `Zz ${token} 100x`, slug: `zz-${token}-100x` });

    const result = await catalogCommands(depsFor(c, admin)).listProducts({ q: `Zz ${token} 100%` });
    assert.equal(result.ok, true);
    if (!result.ok) return;
    assert.deepEqual(result.data.items.map((row) => row.id), [literal]);
  });
});

test("category=none incluye sin categoría y categoría borrada", { skip: !available }, async () => {
  const pool = await testPool();
  await withTestTransaction(pool, async (c) => {
    const admin = await seedAdmin(c);
    const token = randomUUID().slice(0, 8);
    const deletedCategory = await seedCategory(c, true);
    const liveCategory = await seedCategory(c);
    const orphanOfDeleted = await seedProduct(c, {
      title: `None ${token} a`,
      slug: `none-${token}-a`,
      categoryId: deletedCategory,
    });
    const withoutCategory = await seedProduct(c, {
      title: `None ${token} b`,
      slug: `none-${token}-b`,
      categoryId: null,
    });
    const withLiveCategory = await seedProduct(c, {
      title: `None ${token} c`,
      slug: `none-${token}-c`,
      categoryId: liveCategory,
    });

    const result = await catalogCommands(depsFor(c, admin)).listProducts({ q: token, category: "none" });
    assert.equal(result.ok, true);
    if (!result.ok) return;
    const byId = new Map(result.data.items.map((row) => [row.id, row]));
    assert.ok(byId.has(orphanOfDeleted), "la categoría borrada cuenta como sin categoría");
    assert.ok(byId.has(withoutCategory));
    assert.ok(!byId.has(withLiveCategory));
    assert.equal(byId.get(orphanOfDeleted)?.categoryName, null);
    assert.equal(byId.get(withoutCategory)?.categoryName, null);
  });
});

test("variantes: slots camelCase, costo y lectura de proveedor", { skip: !available }, async () => {
  const pool = await testPool();
  await withTestTransaction(pool, async (c) => {
    const admin = await seedAdmin(c);
    const productId = await seedProduct(c, { title: `Var ${randomUUID()}`, slug: `var-${randomUUID()}` });
    const manualId = randomUUID();
    await c.query(
      `INSERT INTO product_variants
         (id, product_id, name, fulfillment_type, price_mode, list_price, is_enabled, position,
          cost_amount, cost_currency,
          price_client_bob_mode, price_client_bob_amount,
          price_client_usd_mode, price_client_usd_margin_pct,
          price_reseller_bob_mode, price_reseller_bob_amount)
       VALUES ($1, $2, 'Manual', 'own_stock', 'fixed', '10.00', true, 1,
               '5.5000', 'USD', 'manual', '12.50', 'derived', '30.0000', 'manual', '9.90')`,
      [manualId, productId],
    );
    const providerVariantId = randomUUID();
    await c.query(
      `INSERT INTO provider_variants (id, provider, external_price_id, cost)
       VALUES ($1, 'vemper', $2, '3.0000')`,
      [providerVariantId, `ext-${randomUUID()}`],
    );
    const providerId = randomUUID();
    await c.query(
      `INSERT INTO product_variants
         (id, product_id, name, fulfillment_type, provider_variant_id, price_mode, list_price,
          is_enabled, cost_amount, cost_currency)
       VALUES ($1, $2, 'Proveedor', 'provider_code', $3, 'commission', '0', true, '3.0000', 'USD')`,
      [providerId, productId, providerVariantId],
    );

    const result = await catalogCommands(depsFor(c, admin)).listVariants({ productId });
    assert.equal(result.ok, true);
    if (!result.ok) return;
    const byId = new Map(result.data.map((row) => [row.id, row]));
    const manual = byId.get(manualId);
    assert.ok(manual);
    assert.equal(manual.isProvider, false);
    assert.deepEqual(manual.slots.clientBob, { mode: "manual", amount: "12.50" });
    assert.deepEqual(manual.slots.clientUsd, { mode: "derived", marginPct: "30.0000" });
    assert.deepEqual(manual.slots.resellerBob, { mode: "manual", amount: "9.90" });
    assert.equal(manual.slots.resellerUsd, null);
    assert.equal(manual.costAmount, "5.5000");
    assert.equal(manual.costCurrency, "USD");
    assert.ok(!("listPrice" in manual) && !("providerVariantId" in manual));

    const provider = byId.get(providerId);
    assert.ok(provider);
    assert.equal(provider.isProvider, true);
    assert.equal(provider.fulfillmentType, "provider_code");
  });
});

test("categorías: productCount cuenta solo productos vivos (AC-PROD-13)", { skip: !available }, async () => {
  const pool = await testPool();
  await withTestTransaction(pool, async (c) => {
    const admin = await seedAdmin(c);
    const categoryId = await seedCategory(c);
    const token = randomUUID().slice(0, 8);
    await seedProduct(c, { title: `Cnt ${token} a`, slug: `cnt-${token}-a`, categoryId });
    await seedProduct(c, { title: `Cnt ${token} b`, slug: `cnt-${token}-b`, categoryId });
    const deleted = randomUUID();
    await c.query(
      `INSERT INTO products (id, category_id, title, slug, deleted_at)
       VALUES ($1, $2, $3, $4, now())`,
      [deleted, categoryId, `Cnt ${token} c`, `cnt-${token}-c`],
    );

    const commands = catalogCommands(depsFor(c, admin));
    let row: CategoryRowDTO | undefined;
    for (let page = 1; page <= 50 && row === undefined; page += 1) {
      const result = await commands.listCategories({ page });
      assert.equal(result.ok, true);
      if (!result.ok) return;
      row = result.data.items.find((item) => item.id === categoryId);
      if (page >= result.data.totalPages) break;
    }
    assert.ok(row);
    assert.equal(row.productCount, 2);
    assert.equal(row.status, "active");
    assert.ok(!("updated_at" in row));
  });
});

test("valida el input y exige sesión admin", { skip: !available }, async () => {
  const pool = await testPool();
  await withTestTransaction(pool, async (c) => {
    const anonymous = await catalogCommands(depsFor(c, null)).listProducts({});
    assert.equal(anonymous.ok, false);
    if (!anonymous.ok) assert.equal(anonymous.error.code, "UNAUTHENTICATED");

    const customer = await catalogCommands(depsFor(c, { userId: randomUUID(), role: "customer" })).listProducts({});
    assert.equal(customer.ok, false);
    if (!customer.ok) assert.equal(ERROR_HTTP_STATUS[customer.error.code as "FORBIDDEN"], 403);

    const admin = await seedAdmin(c);
    const invalid = await catalogCommands(depsFor(c, admin)).listProducts({ category: "otra" as never });
    assert.equal(invalid.ok, false);
    if (!invalid.ok) assert.equal(ERROR_HTTP_STATUS[invalid.error.code as "VALIDATION_FAILED"], 422);

    const emptyQuery = await catalogCommands(depsFor(c, admin)).listProducts({ q: "   " });
    assert.equal(emptyQuery.ok, false);
    if (!emptyQuery.ok) assert.equal(emptyQuery.error.code, "VALIDATION_FAILED");

    const outOfRange = await catalogCommands(depsFor(c, admin)).listProducts({ page: 501 });
    assert.equal(outOfRange.ok, false);
  });
});

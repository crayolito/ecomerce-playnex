/**
 * T2 — listado real de `/admin/productos` (AC-PROD-01/02/11).
 * Nivel 3: PG real, cada test en una TX con ROLLBACK.
 */
import { roleMarkups } from "../helpers/pricing-fixtures.ts";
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

/** Mutaciones abren TX propia: dentro del test se traduce a SAVEPOINT. */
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

function depsFor(client: PoolClient, session: SessionDTO | null): AdminDeps {
  return {
    getSession: async () => session,
    getIp: async () => "203.0.113.7",
    pool: savepointPool(client),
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
  manualFulfillmentType?: "account_pool" | "code_pool" | "manual_topup" | null;
};

async function seedProduct(c: PoolClient, input: SeedProduct): Promise<string> {
  const id = randomUUID();
  await c.query(
    `INSERT INTO products
       (id, category_id, title, slug, status, position, is_featured, description, manual_fulfillment_type)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
    [
      id,
      input.categoryId ?? null,
      input.title,
      input.slug,
      input.status ?? "hidden",
      input.position ?? 0,
      input.isFeatured ?? false,
      `desc ${id.slice(0, 8)}`,
      input.manualFulfillmentType ?? null,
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
      assert.equal(item.stockAvailable, 0, "own_stock sin unidades available cuenta 0");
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

test("variantes: precios camelCase, costo y lectura de proveedor", { skip: !available }, async () => {
  const pool = await testPool();
  await withTestTransaction(pool, async (c) => {
    const admin = await seedAdmin(c);
    const productId = await seedProduct(c, { title: `Var ${randomUUID()}`, slug: `var-${randomUUID()}` });
    const manualId = randomUUID();
    await c.query(
      `INSERT INTO product_variants
         (id, product_id, name, fulfillment_type, price_mode, list_price, is_enabled, position,
          cost_amount, cost_currency,
          price_base_usd, markup_bolivia_client_pct, markup_foreign_client_pct)
       VALUES ($1, $2, 'Manual', 'own_stock', 'fixed', '10.00', true, 1,
               '5.5000', 'USD', '9.90', '30', '30')`,
      [manualId, productId],
    );
    const providerVariantId = randomUUID();
    await c.query(
      `INSERT INTO provider_variants (id, provider, external_price_id, cost)
       VALUES ($1, 'centralone', $2, '3.0000')`,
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
    assert.deepEqual(manual.pricing, {
      baseMode: "manual", baseUsd: "9.90", markups: roleMarkups("30.0000", "0.0000"),
    });
    assert.equal("slots" in manual, false);
    assert.equal(manual.costAmount, "5.5000");
    assert.equal(manual.costCurrency, "USD");
    assert.equal(manual.stockQuantity, null);
    assert.equal(manual.availableUnits, 0, "own_stock sin códigos available");
    assert.ok(!("listPrice" in manual) && !("providerVariantId" in manual));

    const provider = byId.get(providerId);
    assert.ok(provider);
    assert.equal(provider.isProvider, true);
    assert.equal(provider.fulfillmentType, "provider_code");
    assert.equal(provider.stockQuantity, null);
  });
});

test("create/updateVariant persiste stockQuantity en manual_chat", { skip: !available }, async () => {
  const pool = await testPool();
  await withTestTransaction(pool, async (c) => {
    const admin = await seedAdmin(c);
    const productId = await seedProduct(c, {
      title: `Stock ${randomUUID().slice(0, 8)}`,
      slug: `stock-${randomUUID().slice(0, 8)}`,
      status: "active",
      categoryId: null,
    });
    const commands = catalogCommands(depsFor(c, admin));
    const created = await commands.createVariant({ pricing: { baseUsd: "100" },
      productId,
      name: "Manual stock",
      fulfillmentType: "manual_chat",
      stockQuantity: 4,
    });
    assert.equal(created.ok, true);
    if (!created.ok) return;
    const id = String((created.data as { id: string }).id);

    const listed = await commands.listVariants({ productId });
    assert.equal(listed.ok, true);
    if (!listed.ok) return;
    const row = listed.data.find((item) => item.id === id);
    assert.ok(row);
    assert.equal(row.stockQuantity, 4);

    const updated = await commands.updateVariant({ id, stockQuantity: 0 });
    assert.equal(updated.ok, true);
    const listed2 = await commands.listVariants({ productId });
    assert.equal(listed2.ok, true);
    if (!listed2.ok) return;
    assert.equal(listed2.data.find((item) => item.id === id)?.stockQuantity, 0);

    const ownRejected = await commands.createVariant({ pricing: { baseUsd: "100" },
      productId,
      name: "Own with stock",
      fulfillmentType: "own_stock",
      stockQuantity: 2,
    });
    assert.equal(ownRejected.ok, false);
  });
});

test(
  "updateVariant permits catalog edits for Central One providers but keeps ZoneMovie input schema empty",
  { skip: !available },
  async () => {
  const pool = await testPool();
  await withTestTransaction(pool, async (c) => {
    const admin = await seedAdmin(c);
    const productId = await seedProduct(c, {
      title: `Provider variant ${randomUUID().slice(0, 8)}`,
      slug: `provider-variant-${randomUUID().slice(0, 8)}`,
      categoryId: null,
    });
    const vemperMirrorId = randomUUID();
    const zonamovieMirrorId = randomUUID();
    await c.query(
      `INSERT INTO provider_variants (id, provider, external_price_id, cost, stock)
       VALUES ($1, 'centralone', $2, '3.0000', 10), ($3, 'zonamovie', $4, '2.0000', 5)`,
      [vemperMirrorId, `vemper-${randomUUID()}`, zonamovieMirrorId, `zm-${randomUUID()}`],
    );
    const vemperVariantId = randomUUID();
    const zonamovieVariantId = randomUUID();
    await c.query(
      `INSERT INTO product_variants
         (id, product_id, name, fulfillment_type, provider_variant_id, price_mode, list_price,
          is_enabled, position, cost_amount, cost_currency)
       VALUES
         ($1, $3, 'Original Central One name', 'provider_code', $2, 'commission', 0, true, 1, '3.0000', 'USD'),
         ($4, $3, 'Original ZoneMovie name', 'provider_code', $5, 'commission', 0, true, 2, '2.0000', 'USD')`,
      [vemperVariantId, vemperMirrorId, productId, zonamovieVariantId, zonamovieMirrorId],
    );
    const commands = catalogCommands(depsFor(c, admin));

    const updated = await commands.updateVariant({
      id: vemperVariantId,
      name: "Central One admin name",
      position: 4,
      isEnabled: false,
      pricing: { baseMode: "derived", markups: roleMarkups("6.00", "4.00") },
      inputSchema: [{ key: "player_id", label: "Player ID", required: true, type: "text" }],
    });
    assert.equal(updated.ok, true, JSON.stringify(updated));

    const listed = await commands.listVariants({ productId });
    assert.equal(listed.ok, true);
    if (!listed.ok) return;
    const vemper = listed.data.find((row) => row.id === vemperVariantId);
    assert.ok(vemper);
    assert.equal(vemper.provider, "centralone");
    assert.equal(vemper.name, "Central One admin name");
    assert.equal(vemper.position, 4);
    assert.equal(vemper.isEnabled, false);
    assert.equal(vemper.pricing?.baseMode, "derived");
    assert.deepEqual(vemper.pricing?.markups, roleMarkups("6.0000", "4.0000"));
    assert.deepEqual(vemper.inputSchema, [
      { key: "player_id", label: "Player ID", required: true, type: "text" },
    ]);

    const costRejected = await commands.updateVariant({
      id: vemperVariantId,
      costAmount: "9.0000",
      costCurrency: "USD",
    });
    const stockRejected = await commands.updateVariant({ id: vemperVariantId, stockQuantity: 0 });
    assert.equal(costRejected.ok, false);
    assert.equal(stockRejected.ok, false);

    const zoneSchemaRejected = await commands.updateVariant({
      id: zonamovieVariantId,
      inputSchema: [{ key: "player_id", label: "Player ID", required: true, type: "text" }],
    });
    assert.equal(zoneSchemaRejected.ok, false);
    const zonamovie = await c.query<{ input_schema: unknown }>(
      `SELECT input_schema FROM product_variants WHERE id = $1`,
      [zonamovieVariantId],
    );
    assert.deepEqual(zonamovie.rows[0].input_schema, []);
  });
    },
);

test("v_variant_availability: manual_chat respeta stock_quantity", { skip: !available }, async () => {
  const pool = await testPool();
  await withTestTransaction(pool, async (c) => {
    const productId = await seedProduct(c, {
      title: `Avail ${randomUUID().slice(0, 8)}`,
      slug: `avail-${randomUUID().slice(0, 8)}`,
      status: "active",
      categoryId: null,
    });
    const unlimited = randomUUID();
    const zero = randomUUID();
    await c.query(
      `INSERT INTO product_variants
         (id, product_id, name, fulfillment_type, price_mode, list_price, is_enabled, stock_quantity)
       VALUES
         ($1, $3, 'Unlimited', 'manual_chat', 'fixed', '10.00', true, NULL),
         ($2, $3, 'Zero', 'manual_chat', 'fixed', '10.00', true, 0)`,
      [unlimited, zero, productId],
    );
    const rows = await c.query<{ variant_id: string; is_available: boolean }>(
      `SELECT variant_id, is_available FROM v_variant_availability WHERE variant_id = ANY($1::uuid[])`,
      [[unlimited, zero]],
    );
    const byId = new Map(rows.rows.map((row) => [row.variant_id, row.is_available]));
    assert.equal(byId.get(unlimited), true);
    assert.equal(byId.get(zero), false);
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

test("S4: q busca también por nombre de variante viva (sin distinguir mayúsculas) e ignora borradas", { skip: !available }, async () => {
  const pool = await testPool();
  await withTestTransaction(pool, async (c) => {
    const admin = await seedAdmin(c);
    const token = randomUUID().slice(0, 8);
    const withVariant = await seedProduct(c, {
      title: `Busca variante ${token}`,
      slug: `busca-variante-${token}`,
      status: "active",
    });
    const variantName = `Recarga Premium ${token}`;
    await c.query(
      `INSERT INTO product_variants
         (id, product_id, name, fulfillment_type, price_mode, list_price, is_enabled)
       VALUES ($1, $2, $3, 'own_stock', 'fixed', '10.00', true)`,
      [randomUUID(), withVariant, variantName],
    );
    const withDeletedVariant = await seedProduct(c, {
      title: `Busca variante ${token} b`,
      slug: `busca-variante-${token}-b`,
      status: "active",
    });
    await c.query(
      `INSERT INTO product_variants
         (id, product_id, name, fulfillment_type, price_mode, list_price, is_enabled, deleted_at)
       VALUES ($1, $2, $3, 'own_stock', 'fixed', '10.00', true, now())`,
      [randomUUID(), withDeletedVariant, `Borrada ${token}`],
    );

    const commands = catalogCommands(depsFor(c, admin));
    const byVariant = await commands.listProducts({ q: `premium ${token}`.toLowerCase() });
    assert.equal(byVariant.ok, true, JSON.stringify(byVariant));
    if (!byVariant.ok) return;
    assert.deepEqual(byVariant.data.items.map((row) => row.id), [withVariant]);

    const deletedOnly = await commands.listProducts({ q: `Borrada ${token}` });
    assert.equal(deletedOnly.ok, true);
    if (!deletedOnly.ok) return;
    assert.equal(deletedOnly.data.total, 0);
  });
});

test("S4: filtros provider (Admin/proveedor) y listProductProviders coinciden con el origen mostrado", { skip: !available }, async () => {
  const pool = await testPool();
  await withTestTransaction(pool, async (c) => {
    const admin = await seedAdmin(c);
    const token = randomUUID().slice(0, 8);
    const adminProduct = await seedProduct(c, {
      title: `Prov ${token} admin`,
      slug: `prov-${token}-admin`,
      status: "active",
    });
    await seedVariant(c, adminProduct);
    const centralProduct = await seedProduct(c, {
      title: `Prov ${token} central`,
      slug: `prov-${token}-central`,
      status: "active",
    });
    const zoneProduct = await seedProduct(c, {
      title: `Prov ${token} zone`,
      slug: `prov-${token}-zone`,
      status: "active",
    });
    const centralPv = randomUUID();
    const zonePv = randomUUID();
    await c.query(
      `INSERT INTO provider_variants (id, provider, external_price_id, cost)
       VALUES ($1, 'centralone', $2, 5), ($3, 'zonamovie', $4, 5)`,
      [centralPv, `central-${token}`, zonePv, `zone-${token}`],
    );
    await c.query(
      `INSERT INTO product_variants
         (id, product_id, name, fulfillment_type, provider_variant_id, price_mode, list_price, is_enabled, position, cost_amount, cost_currency)
       VALUES
         ($1, $2, 'Central', 'provider_code', $3, 'commission', 0, true, 0, 5, 'USD'),
         ($4, $5, 'Zone', 'provider_code', $6, 'commission', 0, true, 0, 5, 'USD')`,
      [randomUUID(), centralProduct, centralPv, randomUUID(), zoneProduct, zonePv],
    );

    const commands = catalogCommands(depsFor(c, admin));
    const admins = await commands.listProducts({ q: token, provider: "admin" });
    assert.equal(admins.ok, true, JSON.stringify(admins));
    if (!admins.ok) return;
    assert.deepEqual(admins.data.items.map((row) => row.id), [adminProduct]);
    assert.equal(admins.data.items[0]?.provider, null);

    const byCentral = await commands.listProducts({ q: token, provider: "centralone" });
    assert.equal(byCentral.ok, true);
    if (!byCentral.ok) return;
    assert.deepEqual(byCentral.data.items.map((row) => row.id), [centralProduct]);
    assert.equal(byCentral.data.items[0]?.provider, "centralone");

    const byZone = await commands.listProducts({ q: token, provider: "zonamovie" });
    assert.equal(byZone.ok, true);
    if (!byZone.ok) return;
    assert.deepEqual(byZone.data.items.map((row) => row.id), [zoneProduct]);

    const providers = await commands.listProductProviders();
    assert.equal(providers.ok, true, JSON.stringify(providers));
    if (!providers.ok) return;
    assert.ok(providers.data.includes("centralone"));
    assert.ok(providers.data.includes("zonamovie"));
    assert.deepEqual(providers.data, [...new Set(providers.data)]);
  });
});

test("S4: stock Con stock incluye ilimitados y Sin stock incluye cero y sin variantes", { skip: !available }, async () => {
  const pool = await testPool();
  await withTestTransaction(pool, async (c) => {
    const admin = await seedAdmin(c);
    const token = randomUUID().slice(0, 8);
    const withStock = await seedProduct(c, {
      title: `Stock ${token} disponible`,
      slug: `stock-${token}-disponible`,
      status: "active",
    });
    const variantId = randomUUID();
    await c.query(
      `INSERT INTO product_variants
         (id, product_id, name, fulfillment_type, price_mode, list_price, is_enabled)
       VALUES ($1, $2, 'Con unidades', 'own_stock', 'fixed', '10.00', true)`,
      [variantId, withStock],
    );
    await c.query(
      `INSERT INTO stock_units (id, variant_id, payload_enc, content_hash, status)
       VALUES ($1, $2, '\\x01'::bytea, '\\x02'::bytea, 'available')`,
      [randomUUID(), variantId],
    );
    const unlimited = await seedProduct(c, {
      title: `Stock ${token} ilimitado`,
      slug: `stock-${token}-ilimitado`,
      status: "active",
      manualFulfillmentType: "account_pool",
    });
    await c.query(
      `INSERT INTO product_variants
         (id, product_id, name, fulfillment_type, price_mode, list_price, is_enabled, stock_quantity)
       VALUES ($1, $2, 'Ilimitado', 'manual_chat', 'fixed', '10.00', true, NULL)`,
      [randomUUID(), unlimited],
    );
    const zero = await seedProduct(c, {
      title: `Stock ${token} cero`,
      slug: `stock-${token}-cero`,
      status: "active",
    });
    await c.query(
      `INSERT INTO product_variants
         (id, product_id, name, fulfillment_type, price_mode, list_price, is_enabled)
       VALUES ($1, $2, 'Sin unidades', 'own_stock', 'fixed', '10.00', true)`,
      [randomUUID(), zero],
    );
    const noVariants = await seedProduct(c, {
      title: `Stock ${token} sin variantes`,
      slug: `stock-${token}-sin-variantes`,
      status: "active",
    });

    const commands = catalogCommands(depsFor(c, admin));
    const inStock = await commands.listProducts({ q: token, stock: "in" });
    assert.equal(inStock.ok, true, JSON.stringify(inStock));
    if (!inStock.ok) return;
    assert.deepEqual(
      inStock.data.items.map((row) => row.id).sort(),
      [withStock, unlimited].sort(),
    );
    const outStock = await commands.listProducts({ q: token, stock: "out" });
    assert.equal(outStock.ok, true);
    if (!outStock.ok) return;
    assert.deepEqual(
      outStock.data.items.map((row) => row.id).sort(),
      [zero, noVariants].sort(),
    );
  });
});

test("S4: cantidad de variantes (0/1/2/3 o más) y combinación con otros filtros", { skip: !available }, async () => {
  const pool = await testPool();
  await withTestTransaction(pool, async (c) => {
    const admin = await seedAdmin(c);
    const token = randomUUID().slice(0, 8);
    const seedCount = async (suffix: string, live: number, deleted = 0) => {
      const productId = await seedProduct(c, {
        title: `Cantidad ${token} ${suffix}`,
        slug: `cantidad-${token}-${suffix}`,
        status: "active",
      });
      for (let i = 0; i < live; i += 1) await seedVariant(c, productId);
      for (let i = 0; i < deleted; i += 1) await seedVariant(c, productId, true);
      return productId;
    };
    const p0 = await seedCount("cero", 0, 1);
    const p1 = await seedCount("uno", 1);
    const p2 = await seedCount("dos", 2);
    const p3 = await seedCount("tres", 3);

    const commands = catalogCommands(depsFor(c, admin));
    const expectations: Array<[string, string[]]> = [
      ["0", [p0]],
      ["1", [p1]],
      ["2", [p2]],
      ["3plus", [p3]],
    ];
    for (const [variants, ids] of expectations) {
      const result = await commands.listProducts({ q: token, variants });
      assert.equal(result.ok, true, `${variants}: ${JSON.stringify(result)}`);
      if (!result.ok) return;
      assert.deepEqual(result.data.items.map((row) => row.id), ids, `variants=${variants}`);
    }

    const combined = await commands.listProducts({
      q: token,
      status: "active",
      provider: "admin",
      stock: "out",
      variants: "1",
    });
    assert.equal(combined.ok, true);
    if (!combined.ok) return;
    assert.deepEqual(combined.data.items.map((row) => row.id), [p1]);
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

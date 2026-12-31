/**
 * F6 — «Traer todos los productos»: import masivo sin selección ni categoría
 * local, no-pisado de ediciones del admin, categorías locales ocultas,
 * reutilización por slug/nombre y variante nueva de producto existente
 * deshabilitada. Gated sin BD de test (`hasDb`).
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
import { importAllProviderProducts } from "../../src/features/vemper/application/import-all-provider-products.ts";
import { importProviderProducts } from "../../src/features/vemper/application/import-provider-products.ts";
import { assignCategoryIfEmpty } from "../../src/features/vemper/data/provider-import-all.ts";
import type { AdminDeps } from "../../src/features/admin/data/admin-mutation.ts";
import type { SessionDTO } from "../../src/lib/session/types.ts";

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

let adminId = "";
async function adminDeps(): Promise<AdminDeps> {
  const c = await db();
  if (!adminId) {
    adminId = randomUUID();
    await c.query(`INSERT INTO users (id, email, password_hash, role) VALUES ($1, $2, 'x', 'admin')`, [
      adminId,
      `all_${adminId.slice(0, 8)}@test.local`,
    ]);
  }
  const session: SessionDTO = {
    userId: adminId,
    email: `all_${adminId.slice(0, 8)}@test.local`,
    role: "admin",
    emailVerified: true,
  } as SessionDTO;
  return {
    getSession: async () => session,
    getIp: async () => "127.0.0.1",
    pool: c,
    invalidate: () => undefined,
    securitySink: () => undefined,
  };
}

function newProvider(): string {
  return `vall_${randomUUID().replace(/-/g, "").slice(0, 10)}`;
}

async function seedAccount(c: Pool, provider: string, displayName = provider): Promise<void> {
  await c.query(
    `INSERT INTO provider_accounts
       (provider, display_name, enabled, cost_currency, balance_amount, low_balance_threshold,
        sync_interval_minutes, stale_after_intervals)
     VALUES ($1, $2, true, 'USD', 100, 5, 30, 3)`,
    [provider, displayName],
  );
}

type MirrorSeed = {
  externalPriceId: string;
  externalProductId?: string | null;
  title?: string | null;
  name?: string | null;
  cost?: string;
  stock?: number | null;
  validationStatus?: "valid" | "invalid" | "pending";
  isActive?: boolean;
  missingSince?: string | null;
  categoryExternalIds?: string[];
  additionalFields?: Record<string, unknown>;
  raw?: Record<string, unknown>;
};

async function seedMirror(c: Pool, provider: string, seed: MirrorSeed): Promise<string> {
  const result = await c.query<{ id: string }>(
    `INSERT INTO provider_variants
       (provider, external_price_id, external_product_id, external_title, external_name, cost, stock,
        is_active, missing_since, validation_status, validation_reasons, category_external_ids,
        additional_fields, raw)
     VALUES ($1, $2, $3, $4, $5, $6::numeric, $7, $8, $9, $10, '[]'::jsonb, $11, $12::jsonb, $13::jsonb)
     RETURNING id`,
    [
      provider,
      seed.externalPriceId,
      seed.externalProductId ?? null,
      seed.title ?? "Free Fire 210 Diamonds",
      seed.name ?? "Free Fire 210",
      seed.cost ?? "1.9000",
      seed.stock ?? 10,
      seed.isActive ?? true,
      seed.missingSince ?? null,
      seed.validationStatus ?? "valid",
      seed.categoryExternalIds ?? [],
      JSON.stringify(seed.additionalFields ?? { player_id: { required: true } }),
      JSON.stringify(seed.raw ?? { product: { description: "desc", redeem: "canje" } }),
    ],
  );
  return result.rows[0].id;
}

async function seedProviderCategory(
  c: Pool,
  provider: string,
  externalId: string,
  name: string,
  slug: string,
): Promise<void> {
  await c.query(
    `INSERT INTO provider_categories (provider, external_id, name, slug, state, product_count)
     VALUES ($1, $2, $3, $4, true, 0)`,
    [provider, externalId, name, slug],
  );
}

async function cleanup(c: Pool, provider: string): Promise<void> {
  const products = await c.query<{ product_id: string }>(
    `SELECT DISTINCT v.product_id FROM product_variants v
     JOIN provider_variants pv ON pv.id = v.provider_variant_id WHERE pv.provider = $1`,
    [provider],
  );
  await c.query(
    `DELETE FROM product_images image USING product_variants variant, provider_variants mirror
     WHERE image.product_id = variant.product_id
       AND variant.provider_variant_id = mirror.id
       AND mirror.provider = $1`,
    [provider],
  );
  await c.query(`DELETE FROM provider_product_images WHERE provider = $1`, [provider]);
  await c.query(
    `DELETE FROM product_variants v USING provider_variants pv
     WHERE v.provider_variant_id = pv.id AND pv.provider = $1`,
    [provider],
  );
  if (products.rows.length > 0) {
    await c.query(`DELETE FROM product_categories WHERE product_id = ANY($1::uuid[])`, [
      products.rows.map((row) => row.product_id),
    ]);
  }
  for (const row of products.rows) {
    await c.query(`DELETE FROM products WHERE id = $1`, [row.product_id]);
  }
  await c.query(`DELETE FROM provider_categories WHERE provider = $1`, [provider]);
  await c.query(`DELETE FROM provider_variants WHERE provider = $1`, [provider]);
  await c.query(`DELETE FROM provider_accounts WHERE provider = $1`, [provider]);
}

test("F6: trae todos los válidos no vinculados, crea categoría local oculta y producto oculto con is_new", { skip: !hasDb }, async () => {
  const provider = newProvider();
  const c = await db();
  try {
    await seedAccount(c, provider);
    await seedProviderCategory(c, provider, "cat-1", `Juegos ${provider}`, `juegos-${provider}`);
    await seedMirror(c, provider, {
      externalPriceId: "price-1",
      externalProductId: "prod-1",
      categoryExternalIds: ["cat-1"],
    });
    const sourceImage = await c.query<{ id: string }>(
      `INSERT INTO provider_product_images
         (provider, external_product_id, image_key, source_url, image_hash, image_public_id)
       VALUES ($1, 'prod-1', 'square', 'https://cdn.example/square.png', $2, 'provider-square')
       RETURNING id`,
      [provider, "b".repeat(64)],
    );

    const result = await importAllProviderProducts(await adminDeps(), { provider });
    assert.equal(result.ok, true, JSON.stringify(result));
    if (!result.ok) return;
    assert.equal(result.data.productsCreated, 1);
    assert.equal(result.data.variantsCreated, 1);
    assert.equal(result.data.categoriesCreated, 1);
    assert.equal(result.data.skipped.length, 0);

    const product = await c.query<{ status: string; is_new: boolean; category_id: string; title: string }>(
      `SELECT p.status, p.is_new, p.category_id, p.title
         FROM products p JOIN product_variants v ON v.product_id = p.id
         JOIN provider_variants pv ON pv.id = v.provider_variant_id
        WHERE pv.provider = $1 AND pv.external_price_id = 'price-1'`,
      [provider],
    );
    assert.equal(product.rows[0].status, "hidden");
    assert.equal(product.rows[0].is_new, true);

    const linkedProduct = await c.query<{ cover_category_id: string | null }>(
      `SELECT p.cover_category_id
         FROM products p JOIN product_variants v ON v.product_id = p.id
         JOIN provider_variants pv ON pv.id = v.provider_variant_id
        WHERE pv.provider = $1 AND pv.external_price_id = 'price-1'`,
      [provider],
    );
    assert.equal(linkedProduct.rows[0].cover_category_id, product.rows[0].category_id);
    const productCategories = await c.query<{ category_id: string; position: number }>(
      `SELECT pc.category_id, pc.position
         FROM product_categories pc
         JOIN product_variants v ON v.product_id = pc.product_id
         JOIN provider_variants pv ON pv.id = v.provider_variant_id
        WHERE pv.provider = $1 AND pv.external_price_id = 'price-1'`,
      [provider],
    );
    assert.deepEqual(productCategories.rows, [
      { category_id: product.rows[0].category_id, position: 0 },
    ]);

    const category = await c.query<{
      status: string;
      name: string;
      slug: string;
      origin_source: string;
      origin_provider: string | null;
    }>(
      `SELECT status, name, slug, origin_source, origin_provider FROM categories WHERE id = $1`,
      [product.rows[0].category_id],
    );
    assert.equal(category.rows[0].status, "hidden");
    assert.equal(category.rows[0].name, `Juegos ${provider}`);
    assert.equal(category.rows[0].slug, `juegos-${provider.replace(/_/g, "-")}`);
    assert.equal(category.rows[0].origin_source, "provider");
    assert.equal(category.rows[0].origin_provider, provider);

    const variant = await c.query<{ is_enabled: boolean; cost_amount: string; fulfillment_type: string }>(
      `SELECT v.is_enabled, v.cost_amount, v.fulfillment_type
         FROM product_variants v JOIN provider_variants pv ON pv.id = v.provider_variant_id
        WHERE pv.provider = $1 AND pv.external_price_id = 'price-1'`,
      [provider],
    );
    assert.equal(variant.rows[0].is_enabled, true);
    assert.equal(Number(variant.rows[0].cost_amount), 1.9);
    assert.equal(variant.rows[0].fulfillment_type, "provider_code");
    const linkedImage = await c.query<{ public_id: string; is_cover: boolean; provider_product_image_id: string }>(
      `SELECT image.public_id, image.is_cover, image.provider_product_image_id
         FROM product_images image
         JOIN product_variants variant ON variant.product_id = image.product_id
         JOIN provider_variants mirror ON mirror.id = variant.provider_variant_id
        WHERE mirror.provider = $1 AND mirror.external_price_id = 'price-1'`,
      [provider],
    );
    assert.deepEqual(linkedImage.rows, [{
      public_id: "provider-square",
      is_cover: false,
      provider_product_image_id: sourceImage.rows[0].id,
    }]);
  } finally {
    await cleanup(c, provider);
  }
});

test("F6: categoría existente se reutiliza por slug o nombre sin duplicar", { skip: !hasDb }, async () => {
  const provider = newProvider();
  const c = await db();
  try {
    await seedAccount(c, provider);
    const existing = await c.query<{ id: string }>(
      `INSERT INTO categories (name, slug, status) VALUES ($1, $2, 'active') RETURNING id`,
      [`Gaming ${provider}`, `gaming-${provider}`],
    );
    await seedProviderCategory(c, provider, "cat-1", "Gaming", `gaming-${provider}`);
    await seedMirror(c, provider, {
      externalPriceId: "price-1",
      externalProductId: "prod-1",
      categoryExternalIds: ["cat-1"],
    });

    const result = await importAllProviderProducts(await adminDeps(), { provider });
    assert.equal(result.ok, true, JSON.stringify(result));
    if (!result.ok) return;
    assert.equal(result.data.categoriesCreated, 0);

    const linked = await c.query<{ category_id: string }>(
      `SELECT p.category_id FROM products p JOIN product_variants v ON v.product_id = p.id
       JOIN provider_variants pv ON pv.id = v.provider_variant_id WHERE pv.provider = $1`,
      [provider],
    );
    assert.equal(linked.rows[0].category_id, existing.rows[0].id);

    const count = await c.query<{ count: string }>(
      `SELECT count(*)::text AS count FROM categories WHERE deleted_at IS NULL AND slug = $1`,
      [`gaming-${provider}`],
    );
    assert.equal(count.rows[0].count, "1");
  } finally {
    await cleanup(c, provider);
  }
});

test("F6: no pisa ediciones del admin; variante nueva de producto existente nace deshabilitada y propaga costo", { skip: !hasDb }, async () => {
  const provider = newProvider();
  const c = await db();
  try {
    await seedAccount(c, provider);
    const categoryId = (
      await c.query<{ id: string }>(
        `INSERT INTO categories (name, slug, status) VALUES ($1, $2, 'active') RETURNING id`,
        [`Cat ${provider}`, `cat-${provider}`],
      )
    ).rows[0].id;
    await seedMirror(c, provider, { externalPriceId: "price-1", externalProductId: "prod-1", cost: "1.9000" });
    const first = await importProviderProducts(await adminDeps(), {
      provider,
      categoryId,
      externalPriceIds: ["price-1"],
    });
    assert.equal(first.ok, true, JSON.stringify(first));
    if (!first.ok) return;
    const { productId } = first.data.imported[0];

    // El admin edita el producto y su variante: título, descripción, estado,
    // nombre/posición/estado/input_schema de catálogo y precio manual.
    await c.query(
      `UPDATE products SET title = $2, description = 'editado por admin', status = 'active', is_new = false
        WHERE id = $1`,
      [productId, `Título Admin ${provider}`],
    );
    await c.query(
      `UPDATE product_variants
          SET name = 'Nombre admin', position = 42, is_enabled = false,
              input_schema = $2::jsonb,
              price_base_mode = 'manual', price_base_usd = 9.99
        WHERE product_id = $1`,
      [
        productId,
        JSON.stringify([{ key: "admin_field", label: "Campo admin", required: true, type: "text" }]),
      ],
    );

    // Nuevo ítem del mismo producto del proveedor + cambio de costo en el espejo.
    await seedMirror(c, provider, {
      externalPriceId: "price-2",
      externalProductId: "prod-1",
      name: "Free Fire 420",
      title: "Free Fire 420 Diamonds",
      cost: "2.5000",
    });
    await c.query(
      `UPDATE provider_variants SET cost = 3.0000 WHERE provider = $1 AND external_price_id = 'price-1'`,
      [provider],
    );

    const second = await importAllProviderProducts(await adminDeps(), { provider });
    assert.equal(second.ok, true, JSON.stringify(second));
    if (!second.ok) return;
    assert.equal(second.data.productsCreated, 0);
    assert.equal(second.data.variantsExisting, 1);
    assert.equal(second.data.costsUpdated, 1);
    assert.deepEqual(second.data.skipped, [{ externalPriceId: "price-1", reason: "ALREADY_LINKED" }]);

    // Producto: el admin manda (no-pisado).
    const product = await c.query<{ title: string; description: string; status: string; is_new: boolean }>(
      `SELECT title, description, status, is_new FROM products WHERE id = $1`,
      [productId],
    );
    assert.equal(product.rows[0].title, `Título Admin ${provider}`);
    assert.equal(product.rows[0].description, "editado por admin");
    assert.equal(product.rows[0].status, "active");
    assert.equal(product.rows[0].is_new, false);

    // Variante existente: conserva el precio manual; solo se actualiza el costo del espejo.
    const existingVariant = await c.query<{
      name: string;
      position: number;
      is_enabled: boolean;
      input_schema: unknown;
      price_base_mode: string;
      price_base_usd: string;
      cost_amount: string;
    }>(
      `SELECT v.name, v.position, v.is_enabled, v.input_schema,
              v.price_base_mode, v.price_base_usd, v.cost_amount
         FROM product_variants v JOIN provider_variants pv ON pv.id = v.provider_variant_id
        WHERE pv.provider = $1 AND pv.external_price_id = 'price-1'`,
      [provider],
    );
    assert.equal(existingVariant.rows[0].name, "Nombre admin");
    assert.equal(existingVariant.rows[0].position, 42);
    assert.equal(existingVariant.rows[0].is_enabled, false);
    assert.deepEqual(existingVariant.rows[0].input_schema, [
      { key: "admin_field", label: "Campo admin", required: true, type: "text" },
    ]);
    assert.equal(existingVariant.rows[0].price_base_mode, "manual");
    assert.equal(Number(existingVariant.rows[0].price_base_usd), 9.99);
    assert.equal(Number(existingVariant.rows[0].cost_amount), 3);

    // Variante nueva del producto existente: deshabilitada y con stock espejado visible.
    const newVariant = await c.query<{ is_enabled: boolean; stock: number | null }>(
      `SELECT v.is_enabled, pv.stock
         FROM product_variants v JOIN provider_variants pv ON pv.id = v.provider_variant_id
        WHERE pv.provider = $1 AND pv.external_price_id = 'price-2'`,
      [provider],
    );
    assert.equal(newVariant.rows[0].is_enabled, false);
    assert.equal(newVariant.rows[0].stock, 10);

    // Segunda corrida: idempotente (todo vinculado, no duplica).
    const third = await importAllProviderProducts(await adminDeps(), { provider });
    assert.equal(third.ok, true, JSON.stringify(third));
    if (!third.ok) return;
    assert.equal(third.data.productsCreated, 0);
    assert.equal(third.data.variantsCreated, 0);
    assert.equal(third.data.variantsExisting, 0);
    assert.equal(third.data.skipped.length, 2);
  } finally {
    await cleanup(c, provider);
  }
});

test("F6: ítem sin categorías del proveedor crea una categoría oculta con el display_name del proveedor", { skip: !hasDb }, async () => {
  const provider = newProvider();
  const displayName = `Streaming ${provider}`;
  const c = await db();
  try {
    await seedAccount(c, provider, displayName);
    await seedMirror(c, provider, {
      externalPriceId: "price-1",
      externalProductId: null,
      title: "Plan 1 Mes 1 Pantalla",
      name: "Plan 1 Mes 1 Pantalla",
      categoryExternalIds: [],
      additionalFields: {},
    });
    await seedMirror(c, provider, {
      externalPriceId: "price-2",
      externalProductId: null,
      title: "Plan 2 Meses 2 Pantallas",
      name: "Plan 2 Meses 2 Pantallas",
      categoryExternalIds: [],
      additionalFields: {},
    });

    const result = await importAllProviderProducts(await adminDeps(), { provider });
    assert.equal(result.ok, true, JSON.stringify(result));
    if (!result.ok) return;
    assert.equal(result.data.productsCreated, 2);
    assert.equal(result.data.categoriesCreated, 1);

    const products = await c.query<{ category_id: string | null }>(
      `SELECT p.category_id FROM products p JOIN product_variants v ON v.product_id = p.id
       JOIN provider_variants pv ON pv.id = v.provider_variant_id WHERE pv.provider = $1`,
      [provider],
    );
    assert.equal(products.rows.length, 2);
    const ids = new Set(products.rows.map((row) => row.category_id));
    assert.equal(ids.size, 1);
    const categoryId = [...ids][0];
    assert.ok(categoryId);

    const category = await c.query<{ name: string; slug: string; status: string }>(
      `SELECT name, slug, status FROM categories WHERE id = $1`,
      [categoryId],
    );
    assert.equal(category.rows[0].name, displayName);
    assert.equal(category.rows[0].status, "hidden");
    assert.equal(category.rows[0].slug, `streaming-${provider.replace(/_/g, "-")}`);
  } finally {
    await cleanup(c, provider);
  }
});

test("F6: categoría del proveedor del ítem sin categorías se reutiliza si ya existe por nombre", { skip: !hasDb }, async () => {
  const provider = newProvider();
  const displayName = `ZonaMovie ${provider}`;
  const c = await db();
  try {
    await seedAccount(c, provider, displayName);
    const existing = await c.query<{ id: string }>(
      `INSERT INTO categories (name, slug, status) VALUES ($1, $2, 'hidden') RETURNING id`,
      [displayName, `zonamovie-${provider}`],
    );
    await seedMirror(c, provider, {
      externalPriceId: "price-1",
      externalProductId: null,
      title: "Plan 3 Meses",
      name: "Plan 3 Meses",
      categoryExternalIds: [],
      additionalFields: {},
    });

    const result = await importAllProviderProducts(await adminDeps(), { provider });
    assert.equal(result.ok, true, JSON.stringify(result));
    if (!result.ok) return;
    assert.equal(result.data.productsCreated, 1);
    assert.equal(result.data.categoriesCreated, 0);

    const linked = await c.query<{ category_id: string | null }>(
      `SELECT p.category_id FROM products p JOIN product_variants v ON v.product_id = p.id
       JOIN provider_variants pv ON pv.id = v.provider_variant_id WHERE pv.provider = $1`,
      [provider],
    );
    assert.equal(linked.rows[0].category_id, existing.rows[0].id);
  } finally {
    await cleanup(c, provider);
  }
});

test("F6: assignCategoryIfEmpty crea vínculo y portada solo si el producto no tiene categoría ni vínculos", { skip: !hasDb }, async () => {
  const c = await db();
  const productIds: string[] = [];
  const categoryIds: string[] = [];
  try {
    const category = await c.query<{ id: string }>(
      `INSERT INTO categories (name, slug, status) VALUES ($1, $2, 'hidden') RETURNING id`,
      [`Cat ${randomUUID().slice(0, 8)}`, `cat-${randomUUID().slice(0, 8)}`],
    );
    const otherCategory = await c.query<{ id: string }>(
      `INSERT INTO categories (name, slug, status) VALUES ($1, $2, 'hidden') RETURNING id`,
      [`Cat ${randomUUID().slice(0, 8)}`, `cat-${randomUUID().slice(0, 8)}`],
    );
    categoryIds.push(category.rows[0].id, otherCategory.rows[0].id);
    const empty = await c.query<{ id: string }>(
      `INSERT INTO products (title, slug, status) VALUES ($1, $2, 'hidden') RETURNING id`,
      [`P ${randomUUID().slice(0, 8)}`, `p-${randomUUID().slice(0, 8)}`],
    );
    productIds.push(empty.rows[0].id);

    assert.equal(await assignCategoryIfEmpty(c, empty.rows[0].id, category.rows[0].id), true);
    const afterAssign = await c.query<{ category_id: string; cover_category_id: string | null }>(
      `SELECT category_id, cover_category_id FROM products WHERE id = $1`,
      [empty.rows[0].id],
    );
    assert.equal(afterAssign.rows[0].category_id, category.rows[0].id);
    assert.equal(afterAssign.rows[0].cover_category_id, category.rows[0].id);
    const links = await c.query<{ category_id: string; position: number }>(
      `SELECT category_id, position FROM product_categories WHERE product_id = $1`,
      [empty.rows[0].id],
    );
    assert.deepEqual(links.rows, [{ category_id: category.rows[0].id, position: 0 }]);

    // No pisa si ya tiene categoría/vínculos.
    assert.equal(await assignCategoryIfEmpty(c, empty.rows[0].id, otherCategory.rows[0].id), false);
    const unchanged = await c.query<{ category_id: string; cover_category_id: string | null }>(
      `SELECT category_id, cover_category_id FROM products WHERE id = $1`,
      [empty.rows[0].id],
    );
    assert.equal(unchanged.rows[0].category_id, category.rows[0].id);
    assert.equal(unchanged.rows[0].cover_category_id, category.rows[0].id);
    const linksAfter = await c.query<{ category_id: string }>(
      `SELECT category_id FROM product_categories WHERE product_id = $1`,
      [empty.rows[0].id],
    );
    assert.deepEqual(linksAfter.rows, [{ category_id: category.rows[0].id }]);
  } finally {
    if (productIds.length > 0) {
      await c.query(`DELETE FROM product_categories WHERE product_id = ANY($1::uuid[])`, [productIds]);
      await c.query(`DELETE FROM products WHERE id = ANY($1::uuid[])`, [productIds]);
    }
    if (categoryIds.length > 0) {
      await c.query(`DELETE FROM categories WHERE id = ANY($1::uuid[])`, [categoryIds]);
    }
  }
});

test("F6: ítems inválidos, inactivos, faltantes o pendientes se omiten con motivo", { skip: !hasDb }, async () => {
  const provider = newProvider();
  const c = await db();
  try {
    await seedAccount(c, provider);
    await seedMirror(c, provider, { externalPriceId: "bad-1", validationStatus: "invalid" });
    await seedMirror(c, provider, { externalPriceId: "off-1", isActive: false });
    await seedMirror(c, provider, { externalPriceId: "miss-1", missingSince: "2026-12-01T00:00:00.000Z" });
    await seedMirror(c, provider, { externalPriceId: "pend-1", validationStatus: "pending" });

    const result = await importAllProviderProducts(await adminDeps(), { provider });
    assert.equal(result.ok, true, JSON.stringify(result));
    if (!result.ok) return;
    assert.equal(result.data.productsCreated, 0);
    const reasons = new Map(result.data.skipped.map((row) => [row.externalPriceId, row.reason]));
    assert.equal(reasons.get("bad-1"), "INVALID");
    assert.equal(reasons.get("off-1"), "INACTIVE");
    assert.equal(reasons.get("miss-1"), "MISSING");
    assert.equal(reasons.get("pend-1"), "NOT_VALIDATED");
  } finally {
    await cleanup(c, provider);
  }
});

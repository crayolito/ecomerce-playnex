/**
 * AC-CAT-3/4/5, AC-VAL-3/4 — import manual, auto-import y publicación contra la
 * BD de test (gated sin DATABASE_URL_TEST). Cubre nacimiento oculto, validación
 * vigente, idempotencia, categoría obligatoria y el fail-closed de la vista.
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
import { importProviderProducts } from "../../src/features/vemper/application/import-provider-products.ts";
import {
  markProviderProductReviewed,
  publishProviderProduct,
} from "../../src/features/vemper/application/admin-provider-products.ts";
import { buildInputSchemaFromProviderFields } from "../../src/features/vemper/domain/input-schema-from-provider.ts";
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
      `imp_${adminId.slice(0, 8)}@test.local`,
    ]);
  }
  const session: SessionDTO = {
    userId: adminId,
    email: `imp_${adminId.slice(0, 8)}@test.local`,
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
  return `vimp_${randomUUID().replace(/-/g, "").slice(0, 10)}`;
}

async function seedAccount(c: Pool, provider: string): Promise<void> {
  await c.query(
    `INSERT INTO provider_accounts
       (provider, display_name, enabled, cost_currency, balance_amount, low_balance_threshold,
        sync_interval_minutes, stale_after_intervals)
     VALUES ($1, $1, true, 'USD', 100, 5, 30, 3)`,
    [provider],
  );
}

async function seedCategory(c: Pool): Promise<string> {
  const result = await c.query<{ id: string }>(
    `INSERT INTO categories (name, slug, status) VALUES ($1, $2, 'active') RETURNING id`,
    [`Cat ${randomUUID().slice(0, 8)}`, `cat-${randomUUID().slice(0, 8)}`],
  );
  return result.rows[0].id;
}

type MirrorSeed = {
  externalPriceId: string;
  externalProductId?: string | null;
  title?: string | null;
  name?: string | null;
  cost?: string;
  validationStatus?: "valid" | "invalid" | "pending";
  isActive?: boolean;
  missingSince?: string | null;
  additionalFields?: Record<string, unknown>;
  raw?: Record<string, unknown>;
};

async function seedMirror(c: Pool, provider: string, seed: MirrorSeed): Promise<string> {
  const result = await c.query<{ id: string }>(
    `INSERT INTO provider_variants
       (provider, external_price_id, external_product_id, external_title, external_name, cost,
        is_active, missing_since, validation_status, validation_reasons, additional_fields, raw)
     VALUES ($1, $2, $3, $4, $5, $6::numeric, $7, $8, $9, '[]'::jsonb, $10::jsonb, $11::jsonb)
     RETURNING id`,
    [
      provider,
      seed.externalPriceId,
      seed.externalProductId ?? null,
      seed.title ?? "Free Fire 210 Diamonds",
      seed.name ?? "Free Fire 210",
      seed.cost ?? "1.9000",
      seed.isActive ?? true,
      seed.missingSince ?? null,
      seed.validationStatus ?? "valid",
      JSON.stringify(seed.additionalFields ?? { player_id: { required: true } }),
      JSON.stringify(seed.raw ?? { product: { description: "desc", redeem: "canje" } }),
    ],
  );
  return result.rows[0].id;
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
  await c.query(`DELETE FROM provider_sync_runs WHERE provider = $1`, [provider]);
  await c.query(`DELETE FROM provider_variants WHERE provider = $1`, [provider]);
  await c.query(`DELETE FROM provider_accounts WHERE provider = $1`, [provider]);
}

test("AC-CAT-3/4: import válido nace oculto, con costo del espejo, 4 slots derived y input_schema", { skip: !hasDb }, async () => {
  const provider = newProvider();
  const c = await db();
  try {
    await seedAccount(c, provider);
    const categoryId = await seedCategory(c);
    const mirrorId = await seedMirror(c, provider, {
      externalPriceId: "price-1",
      externalProductId: "prod-1",
    });
    const sourceImage = await c.query<{ id: string }>(
      `INSERT INTO provider_product_images
         (provider, external_product_id, image_key, source_url, image_hash, image_public_id)
       VALUES ($1, 'prod-1', 'square', 'https://cdn.example/square.png', $2, 'provider-square')
       RETURNING id`,
      [provider, "a".repeat(64)],
    );

    const result = await importProviderProducts(await adminDeps(), {
      provider,
      categoryId,
      externalPriceIds: ["price-1"],
    });
    assert.equal(result.ok, true, JSON.stringify(result));
    if (!result.ok) return;
    assert.equal(result.data.imported.length, 1);
    const { productId, variantId } = result.data.imported[0];

    const product = await c.query<{
      status: string;
      is_new: boolean;
      category_id: string;
      cover_category_id: string | null;
      input_schema: Array<{ key: string }>;
      title: string;
    }>(
      `SELECT status, is_new, category_id, cover_category_id, input_schema, title
         FROM products WHERE id = $1`,
      [productId],
    );
    assert.equal(product.rows[0].status, "hidden");
    assert.equal(product.rows[0].is_new, true);
    assert.equal(product.rows[0].category_id, categoryId);
    assert.equal(product.rows[0].cover_category_id, categoryId);
    assert.deepEqual(
      product.rows[0].input_schema.map((field) => field.key),
      buildInputSchemaFromProviderFields({ player_id: { required: true } }).map((field) => field.key),
    );
    const productCategories = await c.query<{ category_id: string; position: number }>(
      `SELECT category_id, position FROM product_categories WHERE product_id = $1`,
      [productId],
    );
    assert.deepEqual(productCategories.rows, [{ category_id: categoryId, position: 0 }]);

    const variant = await c.query<{
      provider_variant_id: string;
      fulfillment_type: string;
      is_enabled: boolean;
      cost_amount: string;
      cost_currency: string;
      input_schema: Array<{ key: string; required: boolean }>;
      price_client_bob_mode: string;
      price_client_usd_mode: string;
      price_reseller_bob_mode: string;
      price_reseller_usd_mode: string;
      price_client_usd_margin_pct: string;
    }>(
      `SELECT provider_variant_id, fulfillment_type, is_enabled, cost_amount, cost_currency,
              input_schema, price_client_bob_mode, price_client_usd_mode,
              price_reseller_bob_mode, price_reseller_usd_mode, price_client_usd_margin_pct
         FROM product_variants WHERE id = $1`,
      [variantId],
    );
    const row = variant.rows[0];
    assert.equal(row.provider_variant_id, mirrorId);
    assert.equal(row.fulfillment_type, "provider_code");
    assert.equal(row.is_enabled, true);
    assert.equal(Number(row.cost_amount), 1.9);
    assert.equal(row.cost_currency, "USD");
    const linkedImage = await c.query<{ public_id: string; is_cover: boolean; provider_product_image_id: string }>(
      `SELECT public_id, is_cover, provider_product_image_id
         FROM product_images WHERE product_id = $1`,
      [productId],
    );
    assert.deepEqual(linkedImage.rows, [{
      public_id: "provider-square",
      is_cover: false,
      provider_product_image_id: sourceImage.rows[0].id,
    }]);
    assert.deepEqual(
      row.input_schema.map((field) => field.key),
      buildInputSchemaFromProviderFields({ player_id: { required: true } }).map((field) => field.key),
    );
    for (const mode of [
      row.price_client_bob_mode,
      row.price_client_usd_mode,
      row.price_reseller_bob_mode,
      row.price_reseller_usd_mode,
    ]) {
      assert.equal(mode, "derived");
    }
  } finally {
    await cleanup(c, provider);
  }
});

test("AC-VAL-3: ítem inválido no se importa y el motivo es visible", { skip: !hasDb }, async () => {
  const provider = newProvider();
  const c = await db();
  try {
    await seedAccount(c, provider);
    const categoryId = await seedCategory(c);
    await seedMirror(c, provider, { externalPriceId: "bad-1", validationStatus: "invalid" });

    const result = await importProviderProducts(await adminDeps(), {
      provider,
      categoryId,
      externalPriceIds: ["bad-1", "missing-1"],
    });
    assert.equal(result.ok, true, JSON.stringify(result));
    if (!result.ok) return;
    assert.equal(result.data.imported.length, 0);
    assert.deepEqual(result.data.skipped, [
      { externalPriceId: "bad-1", reason: "INVALID" },
      { externalPriceId: "missing-1", reason: "NOT_FOUND" },
    ]);
    const count = await c.query<{ count: string }>(
      `SELECT count(*)::text AS count FROM product_variants v
       JOIN provider_variants pv ON pv.id = v.provider_variant_id WHERE pv.provider = $1`,
      [provider],
    );
    assert.equal(count.rows[0].count, "0");
  } finally {
    await cleanup(c, provider);
  }
});

test("AC-CAT-3: categoría inexistente rechaza el import completo", { skip: !hasDb }, async () => {
  const provider = newProvider();
  const c = await db();
  try {
    await seedAccount(c, provider);
    await seedMirror(c, provider, { externalPriceId: "price-1" });
    const result = await importProviderProducts(await adminDeps(), {
      provider,
      categoryId: randomUUID(),
      externalPriceIds: ["price-1"],
    });
    assert.equal(result.ok, false);
    if (result.ok) return;
    assert.equal(result.error.code, "CATEGORY_NOT_FOUND");
  } finally {
    await cleanup(c, provider);
  }
});

test("AC-CAT-4: reimportar el mismo ítem es idempotente (no duplica)", { skip: !hasDb }, async () => {
  const provider = newProvider();
  const c = await db();
  try {
    await seedAccount(c, provider);
    const categoryId = await seedCategory(c);
    await seedMirror(c, provider, { externalPriceId: "price-1", externalProductId: "prod-1" });
    const deps = await adminDeps();
    const first = await importProviderProducts(deps, { provider, categoryId, externalPriceIds: ["price-1"] });
    assert.equal(first.ok && first.data.imported.length, 1);
    const second = await importProviderProducts(deps, { provider, categoryId, externalPriceIds: ["price-1"] });
    assert.equal(second.ok, true);
    if (!second.ok) return;
    assert.deepEqual(second.data.skipped, [{ externalPriceId: "price-1", reason: "ALREADY_LINKED" }]);
    const products = await c.query<{ count: string }>(
      `SELECT count(*)::text AS count FROM products p WHERE EXISTS (
         SELECT 1 FROM product_variants v JOIN provider_variants pv ON pv.id = v.provider_variant_id
         WHERE v.product_id = p.id AND pv.provider = $1)`,
      [provider],
    );
    assert.equal(products.rows[0].count, "1");
  } finally {
    await cleanup(c, provider);
  }
});

test("AC-CAT-4/AC-VAL-3: publicar exige validación vigente; revisado limpia is_new", { skip: !hasDb }, async () => {
  const provider = newProvider();
  const c = await db();
  try {
    await seedAccount(c, provider);
    const categoryId = await seedCategory(c);
    await seedMirror(c, provider, { externalPriceId: "price-1", externalProductId: "prod-1" });
    const deps = await adminDeps();
    const imported = await importProviderProducts(deps, { provider, categoryId, externalPriceIds: ["price-1"] });
    assert.equal(imported.ok && imported.data.imported.length, 1);
    if (!imported.ok) return;
    const { productId } = imported.data.imported[0];

    await c.query(
      `UPDATE provider_variants SET validation_status = 'invalid' WHERE provider = $1 AND external_price_id = 'price-1'`,
      [provider],
    );
    const rejected = await publishProviderProduct(deps, { provider, productId });
    assert.equal(rejected.ok, false);
    if (!rejected.ok) assert.equal(rejected.error.code, "PROVIDER_PRODUCT_INVALID");

    await c.query(
      `UPDATE provider_variants SET validation_status = 'valid' WHERE provider = $1 AND external_price_id = 'price-1'`,
      [provider],
    );
    const published = await publishProviderProduct(deps, { provider, productId });
    assert.equal(published.ok, true, JSON.stringify(published));
    const reviewed = await markProviderProductReviewed(deps, { provider, productId });
    assert.equal(reviewed.ok, true);
    const row = await c.query<{ status: string; is_new: boolean }>(
      `SELECT status, is_new FROM products WHERE id = $1`,
      [productId],
    );
    assert.deepEqual(row.rows[0], { status: "active", is_new: false });
  } finally {
    await cleanup(c, provider);
  }
});

test("AC-VAL-3: publicado y luego inválido deja de estar disponible; al volver, se restaura", { skip: !hasDb }, async () => {
  const provider = newProvider();
  const c = await db();
  try {
    await seedAccount(c, provider);
    const categoryId = await seedCategory(c);
    await seedMirror(c, provider, { externalPriceId: "price-1", externalProductId: "prod-1" });
    const deps = await adminDeps();
    const imported = await importProviderProducts(deps, { provider, categoryId, externalPriceIds: ["price-1"] });
    assert.equal(imported.ok && imported.data.imported.length, 1);
    if (!imported.ok) return;
    const { productId, variantId } = imported.data.imported[0];
    await publishProviderProduct(deps, { provider, productId });
    // La vista exige una corrida ok reciente con saldo/umbral conocidos.
    await c.query(
      `INSERT INTO provider_sync_runs (provider, status, started_at, finished_at)
       VALUES ($1, 'ok', now(), now())`,
      [provider],
    );

    const available = async (): Promise<boolean> =>
      (
        await c.query<{ is_available: boolean }>(
          `SELECT is_available FROM v_variant_availability WHERE variant_id = $1`,
          [variantId],
        )
      ).rows[0].is_available;

    assert.equal(await available(), true);
    await c.query(
      `UPDATE provider_variants SET validation_status = 'invalid' WHERE provider = $1 AND external_price_id = 'price-1'`,
      [provider],
    );
    assert.equal(await available(), false);
    const variant = await c.query<{ is_enabled: boolean }>(
      `SELECT is_enabled FROM product_variants WHERE id = $1`,
      [variantId],
    );
    assert.equal(variant.rows[0].is_enabled, true, "is_enabled administrado no se toca");

    await c.query(
      `UPDATE provider_variants SET validation_status = 'valid' WHERE provider = $1 AND external_price_id = 'price-1'`,
      [provider],
    );
    assert.equal(await available(), true);
  } finally {
    await cleanup(c, provider);
  }
});

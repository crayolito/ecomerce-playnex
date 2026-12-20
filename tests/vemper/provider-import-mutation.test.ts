/**
 * Huecos de mutación (AC-TEST-4) del import transaccional.
 *
 * Estos casos matan mutantes que los tests de comportamiento no distinguen:
 * motivos de omisión exactos, fallbacks de título/slug/raw, reutilización de
 * producto y audit de la acción.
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
      `mut_${adminId.slice(0, 8)}@test.local`,
    ]);
  }
  const session: SessionDTO = {
    userId: adminId,
    email: `mut_${adminId.slice(0, 8)}@test.local`,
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
  return `vmut_${randomUUID().replace(/-/g, "").slice(0, 10)}`;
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
  validationStatus?: "valid" | "invalid" | "pending";
  isActive?: boolean;
  missingSince?: string | null;
  raw?: Record<string, unknown> | null;
};

async function seedMirror(c: Pool, provider: string, seed: MirrorSeed): Promise<string> {
  const result = await c.query<{ id: string }>(
    `INSERT INTO provider_variants
       (provider, external_price_id, external_product_id, external_title, external_name, cost,
        is_active, missing_since, validation_status, validation_reasons, additional_fields, raw)
     VALUES ($1, $2, $3, $4, $5, '1.9000', $6, $7, $8, '[]'::jsonb, '{}'::jsonb, $9::jsonb)
     RETURNING id`,
    [
      provider,
      seed.externalPriceId,
      seed.externalProductId ?? null,
      seed.title === undefined ? "Free Fire 210 Diamonds" : seed.title,
      seed.name === undefined ? "Free Fire 210" : seed.name,
      seed.isActive ?? true,
      seed.missingSince ?? null,
      seed.validationStatus ?? "valid",
      seed.raw === undefined ? JSON.stringify({ product: { description: "desc", redeem: "canje" } }) : JSON.stringify(seed.raw),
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
  await c.query(`DELETE FROM provider_variants WHERE provider = $1`, [provider]);
  await c.query(`DELETE FROM provider_accounts WHERE provider = $1`, [provider]);
}

test("AC-CAT-3: cada motivo de omisión del espejo se reporta tal cual", { skip: !hasDb }, async () => {
  const provider = newProvider();
  const c = await db();
  try {
    await seedAccount(c, provider);
    const categoryId = await seedCategory(c);
    await seedMirror(c, provider, { externalPriceId: "pending-1", validationStatus: "pending" });
    await seedMirror(c, provider, { externalPriceId: "inactive-1", isActive: false });
    await seedMirror(c, provider, { externalPriceId: "missing-1", missingSince: "2026-01-01T00:00:00Z" });

    const deps = await adminDeps();
    const result = await importProviderProducts(deps, {
      provider,
      categoryId,
      externalPriceIds: ["pending-1", "inactive-1", "missing-1", "absent-1"],
    });
    assert.equal(result.ok, true, JSON.stringify(result));
    if (!result.ok) return;
    assert.equal(result.data.imported.length, 0);
    assert.deepEqual(result.data.skipped, [
      { externalPriceId: "pending-1", reason: "NOT_VALIDATED" },
      { externalPriceId: "inactive-1", reason: "INACTIVE" },
      { externalPriceId: "missing-1", reason: "MISSING" },
      { externalPriceId: "absent-1", reason: "NOT_FOUND" },
    ]);
  } finally {
    await cleanup(c, provider);
  }
});

test("AC-CAT-3: sin título ni nombre usa el id del precio y slug con prefijo p-", { skip: !hasDb }, async () => {
  const provider = newProvider();
  const c = await db();
  try {
    await seedAccount(c, provider);
    const categoryId = await seedCategory(c);
    await seedMirror(c, provider, {
      externalPriceId: "price-x",
      externalProductId: "prod-x",
      title: "\u{1F525}",
      name: null,
      raw: null,
    });

    const result = await importProviderProducts(await adminDeps(), {
      provider,
      categoryId,
      externalPriceIds: ["price-x"],
    });
    assert.equal(result.ok, true, JSON.stringify(result));
    if (!result.ok) return;
    const { productId } = result.data.imported[0];
    const product = await c.query<{ title: string; slug: string; description: string | null; instructions: string | null }>(
      `SELECT title, slug, description, instructions FROM products WHERE id = $1`,
      [productId],
    );
    assert.equal(product.rows[0].title, "\u{1F525}");
    assert.equal(product.rows[0].slug, "p-price-x");
    assert.equal(product.rows[0].description, null);
    assert.equal(product.rows[0].instructions, null);
  } finally {
    await cleanup(c, provider);
  }
});

test("AC-CRUCE-1: dos precios del mismo producto reutilizan el producto", { skip: !hasDb }, async () => {
  const provider = newProvider();
  const c = await db();
  try {
    await seedAccount(c, provider);
    const categoryId = await seedCategory(c);
    await seedMirror(c, provider, {
      externalPriceId: "p1",
      externalProductId: "same-prod",
      title: "Pack A",
      name: "300 Diamantes",
    });
    await seedMirror(c, provider, {
      externalPriceId: "p2",
      externalProductId: "same-prod",
      title: "Pack A",
      name: "600 Diamantes",
    });

    const result = await importProviderProducts(await adminDeps(), {
      provider,
      categoryId,
      externalPriceIds: ["p1", "p2"],
    });
    assert.equal(result.ok, true, JSON.stringify(result));
    if (!result.ok) return;
    assert.equal(result.data.imported.length, 2, JSON.stringify(result.data));
    assert.equal(result.data.imported[0].productId, result.data.imported[1].productId);
    const products = await c.query<{ count: string }>(
      `SELECT count(*)::text AS count FROM products p WHERE EXISTS (
         SELECT 1 FROM product_variants v JOIN provider_variants pv ON pv.id = v.provider_variant_id
         WHERE v.product_id = p.id AND pv.provider = $1)`,
      [provider],
    );
    assert.equal(products.rows[0].count, "1");
    const variants = await c.query<{ count: string }>(
      `SELECT count(*)::text AS count FROM product_variants v
       JOIN provider_variants pv ON pv.id = v.provider_variant_id WHERE pv.provider = $1`,
      [provider],
    );
    assert.equal(variants.rows[0].count, "2");
  } finally {
    await cleanup(c, provider);
  }
});

test("AC-SEG-1: import sin cuenta rechaza y el exitoso audita la acción", { skip: !hasDb }, async () => {
  const provider = newProvider();
  const c = await db();
  try {
    const categoryId = await seedCategory(c);
    const anonymous = await importProviderProducts(await adminDeps(), {
      provider,
      categoryId,
      externalPriceIds: ["p1"],
    });
    assert.equal(anonymous.ok, false);
    if (!anonymous.ok) assert.equal(anonymous.error.code, "PROVIDER_ACCOUNT_NOT_FOUND");

    await seedAccount(c, provider);
    await seedMirror(c, provider, { externalPriceId: "p1", externalProductId: "prod-1" });
    const ok = await importProviderProducts(await adminDeps(), {
      provider,
      categoryId,
      externalPriceIds: ["p1"],
    });
    assert.equal(ok.ok, true, JSON.stringify(ok));
    const audit = await c.query<{ action: string; entity_id: string }>(
      `SELECT action, entity_id FROM audit_log WHERE action = 'provider.products.import' AND entity_id = $1`,
      [provider],
    );
    assert.deepEqual(audit.rows, [{ action: "provider.products.import", entity_id: provider }]);
  } finally {
    await cleanup(c, provider);
  }
});

test("AC-VAL-4/AC-CAT-3: zonamovie nace sin input_schema y el slug normaliza acentos", { skip: !hasDb }, async () => {
  const provider = newProvider();
  const c = await db();
  try {
    await seedAccount(c, provider);
    const categoryId = await seedCategory(c);
    await c.query(
      `INSERT INTO provider_variants
         (provider, external_price_id, external_product_id, external_title, external_name, cost,
          is_active, validation_status, validation_reasons, additional_fields, raw)
       VALUES ($1, 'plan-1', 'plan-1', '  \u00d1and\u00fa \u00danico!  ', NULL, '1.9000', true, 'valid',
               '[]'::jsonb, '{}'::jsonb, '{"product":{"description":"","redeem":"canje"}}'::jsonb)`,
      [provider],
    );

    const result = await importProviderProducts(await adminDeps(), {
      provider,
      categoryId,
      externalPriceIds: ["plan-1"],
    });
    assert.equal(result.ok, true, JSON.stringify(result));
    if (!result.ok) return;
    const { productId, variantId } = result.data.imported[0];
    const product = await c.query<{ title: string; slug: string; description: string | null; instructions: string | null }>(
      `SELECT title, slug, description, instructions FROM products WHERE id = $1`,
      [productId],
    );
    assert.equal(product.rows[0].title, "  \u00d1and\u00fa \u00danico!  ");
    assert.equal(product.rows[0].slug, "nandu-unico");
    assert.equal(product.rows[0].description, null);
    assert.equal(product.rows[0].instructions, "canje");
    const variant = await c.query<{ name: string; input_schema: unknown }>(
      `SELECT name, input_schema FROM product_variants WHERE id = $1`,
      [variantId],
    );
    assert.equal(variant.rows[0].name, "  \u00d1and\u00fa \u00danico!  ");
    assert.deepEqual(variant.rows[0].input_schema, []);
  } finally {
    await cleanup(c, provider);
  }
});

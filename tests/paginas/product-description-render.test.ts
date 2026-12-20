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
import { sanitizeProductDescriptionForRender } from "../../src/features/product-detail/data.ts";
import { queryProductShell } from "../../src/features/product-detail/lib/product-queries.ts";
import { PRODUCT_DESCRIPTION_HTML_MAX_BYTES } from "../../src/lib/html/constants.ts";

const QUERIES = readFileSync("src/features/product-detail/lib/product-queries.ts", "utf8");
const DATA = readFileSync("src/features/product-detail/data.ts", "utf8");
const INFO = readFileSync("src/features/product-detail/components/product-info.tsx", "utf8");
const TYPES = readFileSync("data/product-detail.types.ts", "utf8");

test("U-20 estático: query selecciona description_html y data lo sanea fail-closed", () => {
  assert.match(
    QUERIES,
    /SELECT p\.id, p\.slug, p\.title, p\.manual_fulfillment_type, p\.input_schema,\s+p\.description, p\.description_html/,
  );
  assert.match(QUERIES, /descriptionHtml: row\.description_html \?\? null/);
  assert.match(TYPES, /descriptionHtml\?: string \| null/);
  assert.match(DATA, /sanitizeProductDescriptionHtml\(raw\)/);
  assert.match(DATA, /if \(!result\.ok\)/);
  assert.match(DATA, /product\.description_html\.render_error/);
  assert.match(DATA, /const descriptionHtml = sanitizeProductDescriptionForRender\(shell\.descriptionHtml, shell\.slug\)/);
  assert.match(DATA, /descriptionHtml,\n\s+howItWorks: shell\.howItWorks/);
});

test("U-20 estático: ProductInfo renderiza SanitizedHtml con fallback plano", () => {
  assert.match(INFO, /activeTab === "description" && product\.descriptionHtml/);
  assert.match(INFO, /className="cms-content cms-content-compact"/);
  assert.match(INFO, /<SanitizedHtml html=\{product\.descriptionHtml\} \/>/);
  assert.match(INFO, /<p>\{panelText\}<\/p>/);
  assert.doesNotMatch(INFO, /dangerouslySetInnerHTML/);
});

test("U-20 helper: saneo, vacío/null y fail-closed sin filtrar HTML envenenado", () => {
  const calls: Array<{ level: string; event: string; fields: Record<string, unknown> }> = [];
  const logger = ((level: string, event: string, fields: Record<string, unknown> = {}) => {
    calls.push({ level, event, fields });
  }) as unknown as Parameters<typeof sanitizeProductDescriptionForRender>[2];

  assert.equal(sanitizeProductDescriptionForRender(null, "slug", logger), null);
  assert.equal(sanitizeProductDescriptionForRender("", "slug", logger), null);
  assert.equal(sanitizeProductDescriptionForRender("<script>x</script>", "slug", logger), null);
  assert.equal(calls.length, 0);

  const clean = sanitizeProductDescriptionForRender(
    `<p onclick="SENTINEL_ONCLICK">Hola<script>SENTINEL_SCRIPT</script><b>mundo</b></p>`,
    "slug",
    logger,
  );
  assert.ok(clean);
  assert.equal(clean.includes("SENTINEL_ONCLICK"), false);
  assert.equal(clean.includes("SENTINEL_SCRIPT"), false);
  assert.equal(clean.includes("onclick"), false);
  assert.match(clean, /<p>Hola<b>mundo<\/b><\/p>/);

  const huge = `<p>${"a".repeat(PRODUCT_DESCRIPTION_HTML_MAX_BYTES)}</p>`;
  assert.equal(sanitizeProductDescriptionForRender(huge, "slug-grande", logger), null);
  assert.equal(calls.length, 1);
  assert.equal(calls[0]!.level, "error");
  assert.equal(calls[0]!.event, "product.description_html.render_error");
  assert.equal(calls[0]!.fields.slug, "slug-grande");
  assert.equal(typeof calls[0]!.fields.correlationId, "string");
  assert.equal(JSON.stringify(calls[0]).includes("SENTINEL"), false);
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

async function inTx(t: { skip: (reason?: string) => void }, fn: (c: PoolClient) => Promise<void>): Promise<void> {
  if (!isHappyPathAvailable()) {
    t.skip("PG no disponible");
    return;
  }
  await withTestTransaction(await testPool(), fn);
}

async function seedProduct(c: PoolClient, descriptionHtml: string | null): Promise<string> {
  const slug = `pdp-desc-${randomUUID().slice(0, 8)}`;
  const id = await c.query<{ id: string }>(
    `INSERT INTO products (title, slug, description, description_html, status)
     VALUES ($1, $2, 'Texto plano de respaldo', $3, 'active') RETURNING id`,
    [`Producto ${slug}`, slug, descriptionHtml],
  );
  await c.query(
    `INSERT INTO product_variants
       (product_id, name, fulfillment_type, price_mode, list_price, is_enabled, input_schema)
     VALUES ($1, 'Variante', 'manual_chat', 'fixed', 1, true, '[]'::jsonb)`,
    [id.rows[0]!.id],
  );
  return slug;
}

test("U-20 PG real: queryProductShell trae description_html y el render lo sanea o cae a plano", async (t) => {
  await inTx(t, async (c) => {
    const poisonedSlug = await seedProduct(
      c,
      `<p onclick="SENTINEL_ONCLICK">Hola<script>SENTINEL_SCRIPT</script><b>mundo</b></p>`,
    );
    const poisoned = await queryProductShell(c, poisonedSlug, undefined);
    assert.ok(poisoned);
    assert.match(poisoned.shell.descriptionHtml ?? "", /SENTINEL_SCRIPT/);
    const rendered = sanitizeProductDescriptionForRender(poisoned.shell.descriptionHtml, poisoned.shell.slug, () => {});
    assert.ok(rendered);
    assert.equal(rendered.includes("SENTINEL_SCRIPT"), false);
    assert.equal(rendered.includes("SENTINEL_ONCLICK"), false);
    assert.match(rendered, /<p>Hola<b>mundo<\/b><\/p>/);

    const plainSlug = await seedProduct(c, null);
    const plain = await queryProductShell(c, plainSlug, undefined);
    assert.ok(plain);
    assert.equal(plain.shell.descriptionHtml, null);
    assert.equal(sanitizeProductDescriptionForRender(plain.shell.descriptionHtml, plain.shell.slug, () => {}), null);
    assert.equal(plain.shell.description, "Texto plano de respaldo");
  });
});

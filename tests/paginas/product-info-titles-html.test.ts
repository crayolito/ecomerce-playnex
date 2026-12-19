/**
 * T4/S3/S7 — PDP: títulos editables para requisitos/instrucciones, HTML saneado
 * fail-closed con fallback a texto plano legacy y compatibilidad con datos existentes.
 */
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
import { sanitizeProductContentHtmlForRender } from "../../src/features/product-detail/data.ts";
import { queryProductShell } from "../../src/features/product-detail/lib/product-queries.ts";
import { PRODUCT_DESCRIPTION_HTML_MAX_BYTES } from "../../src/lib/html/constants.ts";

const QUERIES = readFileSync("src/features/product-detail/lib/product-queries.ts", "utf8");
const DATA = readFileSync("src/features/product-detail/data.ts", "utf8");
const INFO = readFileSync("src/features/product-detail/components/product-info.tsx", "utf8");
const TYPES = readFileSync("data/product-detail.types.ts", "utf8");

test("S3 estático: query/data/DTO traen HTML y títulos de requisitos e instrucciones", () => {
  assert.match(
    QUERIES,
    /p\.requirements_html, p\.requirements_title, p\.instructions_html, p\.instructions_title/,
  );
  assert.match(QUERIES, /howItWorksHtml: normalizeOptionalHtml\(row\.instructions_html\)/);
  assert.match(QUERIES, /howItWorksTitle: normalizeOptionalTitle\(row\.instructions_title\)/);
  assert.match(QUERIES, /termsHtml: normalizeOptionalHtml\(row\.requirements_html\)/);
  assert.match(QUERIES, /termsTitle: normalizeOptionalTitle\(row\.requirements_title\)/);
  assert.match(
    DATA,
    /const howItWorksHtml = sanitizeProductContentHtmlForRender\(\s+shell\.howItWorksHtml,\s+shell\.slug,\s+"instructions_html",\s+\)/,
  );
  assert.match(
    DATA,
    /const termsHtml = sanitizeProductContentHtmlForRender\(\s+shell\.termsHtml,\s+shell\.slug,\s+"requirements_html",\s+\)/,
  );
  assert.match(DATA, /howItWorksHtml,\n\s+howItWorksTitle: shell\.howItWorksTitle/);
  assert.match(DATA, /termsHtml,\n\s+termsTitle: shell\.termsTitle/);
  assert.match(TYPES, /howItWorksHtml\?: string \| null/);
  assert.match(TYPES, /howItWorksTitle\?: string \| null/);
  assert.match(TYPES, /termsHtml\?: string \| null/);
  assert.match(TYPES, /termsTitle\?: string \| null/);
});

test("S3 estático: ProductInfo usa títulos guardados con default y SanitizedHtml/fallback plano", () => {
  assert.match(INFO, /label: "Cómo funciona \/ Cómo canjear"/);
  assert.match(INFO, /label: "Términos y condiciones"/);
  assert.match(INFO, /product\.howItWorksTitle\?\.trim\(\) \|\| tab\.label/);
  assert.match(INFO, /product\.termsTitle\?\.trim\(\) \|\| tab\.label/);
  assert.match(INFO, /\{tabLabel\(tab\)\}/);
  assert.match(INFO, /activeTab === "description" && product\.descriptionHtml/);
  assert.match(INFO, /activeTab === "how" && product\.howItWorksHtml/);
  assert.match(INFO, /activeTab === "terms" && product\.termsHtml/);
  assert.match(INFO, /<SanitizedHtml html=\{product\.descriptionHtml\} \/>/);
  assert.match(INFO, /<SanitizedHtml html=\{product\.howItWorksHtml\} \/>/);
  assert.match(INFO, /<SanitizedHtml html=\{product\.termsHtml\} \/>/);
  assert.match(INFO, /<p>\{panelText\}<\/p>/);
  assert.doesNotMatch(INFO, /dangerouslySetInnerHTML/);
});

test("S3 helper: sanea requisitos/instrucciones, null/vacío, fail-closed con log acotado", () => {
  const calls: Array<{ level: string; event: string; fields: Record<string, unknown> }> = [];
  const logger = ((level: string, event: string, fields: Record<string, unknown> = {}) => {
    calls.push({ level, event, fields });
  }) as unknown as Parameters<typeof sanitizeProductContentHtmlForRender>[3];

  assert.equal(sanitizeProductContentHtmlForRender(null, "slug", "requirements_html", logger), null);
  assert.equal(sanitizeProductContentHtmlForRender("", "slug", "instructions_html", logger), null);
  assert.equal(calls.length, 0);

  const dirty = `<p onclick="SENTINEL_ONCLICK">Paso 1<script>SENTINEL_SCRIPT</script><b>importante</b></p>`;
  const cleanRequirements = sanitizeProductContentHtmlForRender(dirty, "slug", "requirements_html", logger);
  assert.ok(cleanRequirements);
  assert.equal(cleanRequirements.includes("SENTINEL"), false);
  assert.equal(cleanRequirements.includes("onclick"), false);
  assert.match(cleanRequirements, /<p>Paso 1<b>importante<\/b><\/p>/);

  const huge = `<p>${"a".repeat(PRODUCT_DESCRIPTION_HTML_MAX_BYTES)}</p>`;
  assert.equal(sanitizeProductContentHtmlForRender(huge, "slug-req", "requirements_html", logger), null);
  assert.equal(sanitizeProductContentHtmlForRender(huge, "slug-inst", "instructions_html", logger), null);
  assert.equal(calls.length, 2);
  assert.equal(calls[0]!.level, "error");
  assert.equal(calls[0]!.event, "product.requirements_html.render_error");
  assert.equal(calls[0]!.fields.slug, "slug-req");
  assert.equal(calls[0]!.fields.reason, "CONTENT_HTML_TOO_LARGE");
  assert.equal(typeof calls[0]!.fields.correlationId, "string");
  assert.equal(calls[1]!.event, "product.instructions_html.render_error");
  assert.equal(calls[1]!.fields.slug, "slug-inst");
  assert.equal(JSON.stringify(calls).includes("SENTINEL"), false);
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

async function seedProduct(
  c: PoolClient,
  values: {
    requirements: string | null;
    requirementsHtml: string | null;
    requirementsTitle: string | null;
    instructions: string | null;
    instructionsHtml: string | null;
    instructionsTitle: string | null;
  },
): Promise<string> {
  const slug = `pdp-info-${randomUUID().slice(0, 8)}`;
  const id = await c.query<{ id: string }>(
    `INSERT INTO products
       (title, slug, requirements, requirements_html, requirements_title,
        instructions, instructions_html, instructions_title, status)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'active') RETURNING id`,
    [
      `Producto ${slug}`,
      slug,
      values.requirements,
      values.requirementsHtml,
      values.requirementsTitle,
      values.instructions,
      values.instructionsHtml,
      values.instructionsTitle,
    ],
  );
  await c.query(
    `INSERT INTO product_variants
       (product_id, name, fulfillment_type, price_mode, list_price, is_enabled, input_schema)
     VALUES ($1, 'Variante', 'manual_chat', 'fixed', 1, true, '[]'::jsonb)`,
    [id.rows[0]!.id],
  );
  return slug;
}

test("S3 PG real: HTML/títulos nuevos, títulos con trim, legacy sin HTML y saneo fail-closed", async (t) => {
  await inTx(t, async (c) => {
    const modernSlug = await seedProduct(c, {
      requirements: "Requisito plano de respaldo",
      requirementsHtml: `<p onclick="SENTINEL_ONCLICK">Requisito <b>HTML</b><script>SENTINEL_SCRIPT</script></p>`,
      requirementsTitle: "  Requisitos del juego  ",
      instructions: "Instrucción plana de respaldo",
      instructionsHtml: `<p>Paso 1</p><ul><li>Canjeá el código</li></ul>`,
      instructionsTitle: "Cómo activar",
    });
    const modern = await queryProductShell(c, modernSlug, undefined);
    assert.ok(modern);
    assert.equal(modern.shell.termsTitle, "Requisitos del juego");
    assert.equal(modern.shell.howItWorksTitle, "Cómo activar");
    assert.match(modern.shell.termsHtml ?? "", /SENTINEL_SCRIPT/);
    const safeRequirements = sanitizeProductContentHtmlForRender(
      modern.shell.termsHtml,
      modern.shell.slug,
      "requirements_html",
      () => {},
    );
    assert.ok(safeRequirements);
    assert.equal(safeRequirements.includes("SENTINEL"), false);
    assert.equal(safeRequirements.includes("onclick"), false);
    assert.match(safeRequirements, /<p>Requisito <b>HTML<\/b><\/p>/);
    const safeInstructions = sanitizeProductContentHtmlForRender(
      modern.shell.howItWorksHtml,
      modern.shell.slug,
      "instructions_html",
      () => {},
    );
    assert.equal(safeInstructions, "<p>Paso 1</p><ul><li>Canjeá el código</li></ul>");
    assert.equal(modern.shell.terms, "Requisito plano de respaldo");
    assert.equal(modern.shell.howItWorks, "Instrucción plana de respaldo");

    const legacySlug = await seedProduct(c, {
      requirements: "Términos legacy",
      requirementsHtml: null,
      requirementsTitle: null,
      instructions: "Instrucciones legacy",
      instructionsHtml: null,
      instructionsTitle: null,
    });
    const legacy = await queryProductShell(c, legacySlug, undefined);
    assert.ok(legacy);
    assert.equal(legacy.shell.terms, "Términos legacy");
    assert.equal(legacy.shell.howItWorks, "Instrucciones legacy");
    assert.equal(legacy.shell.termsHtml, null);
    assert.equal(legacy.shell.howItWorksHtml, null);
    assert.equal(legacy.shell.termsTitle, null);
    assert.equal(legacy.shell.howItWorksTitle, null);
    assert.equal(sanitizeProductContentHtmlForRender(legacy.shell.termsHtml, legacy.shell.slug, "requirements_html", () => {}), null);
    assert.equal(sanitizeProductContentHtmlForRender(legacy.shell.howItWorksHtml, legacy.shell.slug, "instructions_html", () => {}), null);
  });
});

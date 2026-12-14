import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { after, test } from "node:test";
import type { Pool } from "pg";
import {
  ensureSchemaOnce,
  isHappyPathAvailable,
  openHarnessPool,
  resolveTestDatabaseUrl,
  withTestTransaction,
} from "../../scripts/pg-test-harness.mjs";
import { loadPreviewContent } from "../../src/features/content-pages/data/public-preview.ts";
import { loadPublishedContentPage } from "../../src/features/content-pages/data/published-page.ts";
import { sanitizeProductDescriptionForRender } from "../../src/features/product-detail/data.ts";
import { queryProductShell } from "../../src/features/product-detail/lib/product-queries.ts";

const POISON = `<p onclick="SENTINEL_ONCLICK">Hola<script>SENTINEL_SCRIPT</script></p>
<svg onload="SENTINEL_SVG"><circle/></svg><img src="javascript:SENTINEL_JS" onerror="SENTINEL_ONERROR">
<iframe src="https://evil.example">SENTINEL_IFRAME</iframe><style>body{display:none}</style><form><input></form>`;

const SINKS = {
  public: readFileSync("src/app/(shop)/[slug]/page.tsx", "utf8"),
  preview: readFileSync("src/app/(preview)/admin-preview/[id]/page.tsx", "utf8"),
};

function assertNoSentinels(html: string, label: string): void {
  for (const sentinel of [
    "SENTINEL_ONCLICK", "SENTINEL_SCRIPT", "SENTINEL_SVG", "SENTINEL_JS",
    "SENTINEL_ONERROR", "SENTINEL_IFRAME",
  ]) {
    assert.equal(html.includes(sentinel), false, `${label}: ${sentinel}`);
  }
  assert.doesNotMatch(html, /<script|<svg|<iframe|<style|<form|onerror=|onclick=|javascript:/i, label);
  assert.match(html, /Hola/, label);
}

test("U-23 estático: rutas pública y preview pasan HTML saneado al sink único", () => {
  assert.match(SINKS.public, /<SanitizedHtml html=\{page\.html\} \/>/);
  assert.match(SINKS.preview, /<SanitizedHtml html=\{content\.html\} \/>/);
  assert.doesNotMatch(SINKS.public, /dangerouslySetInnerHTML/);
  assert.doesNotMatch(SINKS.preview, /dangerouslySetInnerHTML/);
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

test("U-23/AC-PG-05/06 PG real: fila SQL envenenada se sanea en página pública, preview y descripción", async (t) => {
  if (!isHappyPathAvailable()) {
    t.skip("PG no disponible");
    return;
  }
  await withTestTransaction(await testPool(), async (c) => {
    const slug = `poison-${randomUUID().slice(0, 8)}`;
    const page = await c.query<{ id: string }>(
      `INSERT INTO content_pages (slug, title, html, status) VALUES ($1, 'Envenenada', $2, 'draft') RETURNING id`,
      [slug, POISON],
    );
    const pageId = page.rows[0]!.id;
    const version = await c.query<{ id: string }>(
      `INSERT INTO content_page_versions (page_id, version, title, html)
       VALUES ($1, 1, 'Envenenada', $2) RETURNING id`,
      [pageId, POISON],
    );
    await c.query(
      `UPDATE content_pages SET status = 'published', published_version_id = $1 WHERE id = $2`,
      [version.rows[0]!.id, pageId],
    );

    const published = await loadPublishedContentPage(c, slug);
    assert.ok(published, "la página publicada se sirve");
    assertNoSentinels(published.html, "pública");

    const previewDraft = await loadPreviewContent(c, { id: pageId });
    assert.ok(previewDraft);
    assertNoSentinels(previewDraft.html, "preview borrador");
    const previewSnapshot = await loadPreviewContent(c, { id: pageId, version: 1 });
    assert.ok(previewSnapshot);
    assertNoSentinels(previewSnapshot.html, "preview snapshot");

    const productSlug = `pdp-poison-${randomUUID().slice(0, 8)}`;
    const product = await c.query<{ id: string }>(
      `INSERT INTO products (title, slug, description, description_html, status)
       VALUES ('PDD', $1, 'Plano', $2, 'active') RETURNING id`,
      [productSlug, POISON],
    );
    await c.query(
      `INSERT INTO product_variants
         (product_id, name, fulfillment_type, price_mode, list_price, is_enabled, input_schema)
       VALUES ($1, 'V', 'manual_chat', 'fixed', 1, true, '[]'::jsonb)`,
      [product.rows[0]!.id],
    );
    const shell = await queryProductShell(c, productSlug, undefined);
    assert.ok(shell);
    const rendered = sanitizeProductDescriptionForRender(shell.shell.descriptionHtml, shell.shell.slug, () => {});
    assert.ok(rendered, "la descripción saneada queda disponible");
    assertNoSentinels(rendered, "PDP descriptionHtml");
  });
});

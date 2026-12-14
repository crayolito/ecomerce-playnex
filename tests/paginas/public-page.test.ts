import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  createEphemeralTestDatabase,
  dropEphemeralTestDatabase,
  isHappyPathAvailable,
} from "../../scripts/pg-test-harness.mjs";
import { getPublishedContentPage } from "../../src/features/content-pages/data/published-page.ts";
import { __endPoolForTests, getPool } from "../../src/lib/db/pool.ts";
import { htmlToPlainText } from "../../src/lib/html/plain-text.ts";

const PAGE = readFileSync("src/app/(shop)/[slug]/page.tsx", "utf8");
const NOT_FOUND = readFileSync("src/app/(shop)/[slug]/not-found.tsx", "utf8");
const GLOBALS = readFileSync("src/app/globals.css", "utf8");

test("U-19 estático: página pública valida slug, 404 uniforme y único sink", () => {
  assert.match(PAGE, /export const dynamic = "force-dynamic"/);
  assert.match(PAGE, /params: Promise<\{ slug: string \}>/);
  assert.match(PAGE, /SLUG_RE\.test\(slug\)/);
  assert.match(PAGE, /PAGE_SLUG_MAX_LENGTH/);
  assert.match(PAGE, /isReservedSlug\(slug\)/);
  assert.match(PAGE, /getPublishedContentPage\(slug\)/);
  assert.match(PAGE, /if \(!page\) notFound\(\)/);
  assert.match(PAGE, /<main className="mx-auto w-full max-w-3xl px-4 py-8 sm:px-6 sm:py-12">/);
  assert.match(PAGE, /<article className="cms-content">/);
  assert.match(PAGE, /<h1>\{page\.title\}<\/h1>/);
  assert.match(PAGE, /<SanitizedHtml html=\{page\.html\} \/>/);
  assert.doesNotMatch(PAGE, /dangerouslySetInnerHTML/);
  assert.doesNotMatch(PAGE, /StoreHeader|StoreFooter/);
});

test("U-19 metadata: title, description 160, canonical, robots y sin borrador", () => {
  assert.match(PAGE, /export async function generateMetadata/);
  assert.match(PAGE, /`\$\{page\.title\} \| PlayNexStore`/);
  assert.match(PAGE, /htmlToPlainText\(page\.html, 160\)/);
  assert.match(PAGE, /alternates: \{ canonical: `\/\$\{slug\}` \}/);
  assert.match(PAGE, /robots: \{ index: true, follow: true \}/);
  assert.match(PAGE, /robots: \{ index: false, follow: false \}/);
  assert.doesNotMatch(PAGE, /openGraph|og:image|images:/);
  assert.equal(htmlToPlainText(`<p>${"a".repeat(300)}</p>`, 160).length, 160);
});

test("U-19 estático: not-found branded con link a / y tokens", () => {
  assert.match(NOT_FOUND, /import Link from "next\/link"/);
  assert.match(NOT_FOUND, /Página no encontrada/);
  assert.match(NOT_FOUND, /href="\/"/);
  assert.match(NOT_FOUND, /text-muted/);
  assert.match(NOT_FOUND, /text-text/);
  assert.doesNotMatch(NOT_FOUND, /#[0-9a-f]{3,8}\b|rgba?\(/i);
});

test("U-19 CSS cms-content: tokens, sin literales de color y reglas móviles", () => {
  const start = GLOBALS.indexOf("/* Contenido CMS");
  assert.ok(start > 0, "bloque .cms-content presente");
  const block = GLOBALS.slice(start);
  assert.match(block, /\.cms-content/);
  assert.match(block, /overflow-wrap:anywhere/);
  assert.match(block, /max-width:100%/);
  assert.match(block, /var\(--color-text\)/);
  assert.match(block, /var\(--color-action\)/);
  assert.match(block, /var\(--color-surface\)/);
  assert.match(block, /var\(--elevation-sm\)/);
  assert.match(block, /\.cms-content table/);
  assert.match(block, /\.cms-content img/);
  assert.match(block, /@media \(max-width: 48rem\)/);
  assert.match(block, /overflow-x: auto/);
  assert.match(block, /min-height:44px/);
  assert.equal(/#[0-9a-f]{3,8}\b/i.test(block), false, "sin hex en .cms-content");
  assert.equal(/rgba?\(|hsla?\(/i.test(block), false, "sin colores funcionales literales");
});

test("U-19 PG real: getPublishedContentPage solo sirve publicada y sanea la fila", async (t) => {
  if (!isHappyPathAvailable()) {
    t.skip("PG no disponible");
    return;
  }
  const ephemeral = await createEphemeralTestDatabase("pubpage");
  process.env.DATABASE_URL = ephemeral.url;
  process.env.PLAYNEX_DB_HARNESS = "1";
  try {
    const pool = getPool();
    const slug = `pub-${randomUUID().slice(0, 8)}`;
    const created = await pool.query<{ id: string }>(
      `INSERT INTO content_pages (slug, title, html, status) VALUES ($1, $2, $3, 'draft') RETURNING id`,
      [slug, "Publicada", "<p>borrador</p>"],
    );
    const pageId = created.rows[0]!.id;
    assert.equal(await getPublishedContentPage(slug), null, "borrador no se sirve");

    const version = await pool.query<{ id: string }>(
      `INSERT INTO content_page_versions (page_id, version, title, html)
       VALUES ($1, 1, 'Publicada', $2) RETURNING id`,
      [pageId, '<p onclick="alert(1)">Hola<script>alert(2)</script><b>mundo</b></p>'],
    );
    await pool.query(
      `UPDATE content_pages SET status = 'published', published_version_id = $1 WHERE id = $2`,
      [version.rows[0]!.id, pageId],
    );
    const published = await getPublishedContentPage(slug);
    assert.ok(published);
    assert.equal(published.title, "Publicada");
    assert.equal(published.html.includes("onclick"), false);
    assert.equal(published.html.includes("<script"), false);
    assert.match(published.html, /<p>Hola<b>mundo<\/b><\/p>/);

    await pool.query(
      `UPDATE content_pages SET status = 'draft', published_version_id = NULL WHERE id = $1`,
      [pageId],
    );
    assert.equal(await getPublishedContentPage(slug), null, "despublicada no se sirve");
    assert.equal(await getPublishedContentPage(`no-existe-${randomUUID().slice(0, 8)}`), null);
    for (const bad of ["admin", "home", "Mayus", "a--b", ""]) {
      assert.equal(await getPublishedContentPage(bad), null, bad);
    }
  } finally {
    await __endPoolForTests();
    delete process.env.DATABASE_URL;
    delete process.env.PLAYNEX_DB_HARNESS;
    await dropEphemeralTestDatabase(ephemeral.url);
  }
});

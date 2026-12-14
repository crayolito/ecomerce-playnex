import assert from "node:assert/strict";
import { test } from "node:test";
import pg from "pg";
import { shopHomeMocks } from "../../data/shop-home";
import { validateHomeContent } from "../../src/features/shop-home/content/validate";
import {
  buildSeedHomeContent,
  loadFeaturedProductIds,
  seedHomeEditable,
} from "../../scripts/seed-home-editable.mts";

test("T-07 contenido del seed valida y mantiene paridad de secciones/chrome/textos con el mock", () => {
  const catIds = new Map(
    shopHomeMocks.categories.map((c, i) => [
      c.id,
      `00000000-0000-4000-8000-${String(i + 1).padStart(12, "0")}`,
    ]),
  );
  const content = buildSeedHomeContent({
    categoryIdsBySlug: catIds,
    featuredProductIds: [
      "11111111-1111-4111-8111-111111111111",
      "22222222-2222-4222-8222-222222222222",
    ],
  });
  const validated = validateHomeContent(content);
  assert.equal(validated.ok, true, JSON.stringify(validated));
  assert.deepEqual(
    content.sections.map((s) => s.type),
    ["hero", "promotions", "why_us", "payments"],
  );
  const hero = content.sections[0];
  assert.ok(hero.type === "hero");
  assert.equal(hero.slides.length, shopHomeMocks.slides.length);
  for (const slide of hero.slides) {
    assert.equal(slide.destination.type, "none", "href # se migra a none");
  }
  const promotions = content.sections[1];
  assert.ok(promotions.type === "promotions");
  assert.equal(promotions.items.length, 2);
  assert.equal(promotions.items[0].ribbon, null);
  const why = content.sections[2];
  assert.ok(why.type === "why_us");
  assert.equal(why.features.length, shopHomeMocks.features.length);

  const header = content.chrome.header;
  assert.equal(header.logo, null);
  assert.equal(header.categories.items.length, 8);
  assert.ok(header.promo?.active);
  assert.equal(header.promo?.destination.type, "category");
  if (header.promo?.destination.type === "category") {
    assert.equal(
      header.promo.destination.categoryId,
      catIds.get("gift-cards"),
    );
  }
  assert.equal(header.menu.length, 0);

  const footer = content.chrome.footer;
  assert.equal(footer.description, shopHomeMocks.footerDescription);
  assert.equal(footer.copyrightText, shopHomeMocks.copyright);
  assert.equal(
    footer.groups.some((g) => g.title === "Legal"),
    false,
    "no se siembran links legales",
  );
  const allLinks = footer.groups.flatMap((g) => g.links);
  for (const link of allLinks) {
    assert.ok(
      link.destination.type !== "url" ||
        !link.destination.url.includes("#"),
      "sin href #",
    );
  }
  assert.equal(
    footer.groups
      .flatMap((g) => g.links)
      .filter((l) => l.destination.type === "none").length,
    5,
  );
  const catalog = allLinks.find((l) => l.label === "Catálogo");
  assert.deepEqual(catalog?.destination, { type: "page", page: "catalogo" });
  // socials url null → icono sin link, sin href="#"
  assert.equal(footer.socials.length, 3);
  assert.equal(footer.socials.every((s) => s.url === null), true);
  assert.equal(JSON.stringify(content).includes('"#"'), false);
});

test("T-07 seed en base efímera: v1 published, v2 draft, 8 categorías, idempotente y sin inventar productos/settings", async (t) => {
  const url = process.env.DATABASE_URL_TEST;
  if (!url) {
    t.skip("DATABASE_URL_TEST ausente");
    return;
  }
  const harness = await import("../../scripts/pg-test-harness.mjs");
  if (!harness.isHappyPathAvailable()) {
    t.skip("PG no disponible");
    return;
  }
  const { url: dbUrl } = await harness.createEphemeralTestDatabase("seedhome");
  const pool = new pg.Pool({ connectionString: dbUrl, max: 1 });
  try {
    const before = await pool.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM products`,
    );
    assert.equal(before.rows[0].n, 0);
    const settingsBefore = await pool.query(
      `SELECT support_whatsapp FROM store_settings WHERE id = true`,
    );

    const first = await seedHomeEditable(pool);
    assert.deepEqual(first, {
      seeded: true,
      categoriesCreated: 8,
      featuredCount: 0,
      publishedVersion: 1,
      draftVersion: 2,
    });

    const pages = await pool.query<{ id: string }>(
      `SELECT id FROM storefront_pages WHERE slug = 'home'`,
    );
    assert.equal(pages.rowCount, 1);
    const pageId = pages.rows[0].id;

    const versions = await pool.query<{
      version: number;
      status: string;
      change_kind: string;
      revision: number;
      published_at: Date | null;
      restored_from_version: number | null;
      content: unknown;
    }>(
      `SELECT version, status, change_kind, revision, published_at, restored_from_version, content
       FROM page_versions WHERE page_id = $1 ORDER BY version`,
      [pageId],
    );
    assert.equal(versions.rowCount, 2);
    const [published, draft] = versions.rows;
    assert.equal(published.version, 1);
    assert.equal(published.status, "published");
    assert.equal(published.change_kind, "seed");
    assert.equal(published.revision, 1);
    assert.ok(published.published_at);
    assert.equal(published.restored_from_version, null);
    assert.equal(draft.version, 2);
    assert.equal(draft.status, "draft");
    assert.equal(draft.change_kind, "save");
    assert.equal(draft.revision, 1);
    assert.equal(draft.published_at, null);
    assert.deepEqual(draft.content, published.content);

    const parsed = validateHomeContent(published.content);
    assert.equal(parsed.ok, true);
    if (!parsed.ok) return;
    assert.equal(parsed.value.chrome.footer.groups.some((g) => g.title === "Legal"), false);
    // products y settings intactos
    const afterProducts = await pool.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM products`,
    );
    assert.equal(afterProducts.rows[0].n, 0);
    const settingsAfter = await pool.query(
      `SELECT support_whatsapp FROM store_settings WHERE id = true`,
    );
    assert.deepEqual(settingsAfter.rows, settingsBefore.rows);
    const legal = await pool.query(
      `SELECT 1 FROM content_pages WHERE status = 'published' AND slug IN ('terminos','privacidad')`,
    );
    assert.equal(legal.rowCount, 0, "no siembra páginas legales");
    const cats = await pool.query<{ count: number }>(
      `SELECT count(*)::int AS count FROM categories WHERE deleted_at IS NULL`,
    );
    assert.equal(cats.rows[0].count, 8);

    // Segunda corrida: no-op total, no cambia revisiones ni duplica.
    const second = await seedHomeEditable(pool);
    assert.deepEqual(second, { seeded: false, reason: "already_seeded" });
    const versionsAfter = await pool.query(
      `SELECT version, status, revision, change_kind FROM page_versions WHERE page_id = $1 ORDER BY version`,
      [pageId],
    );
    assert.deepEqual(versionsAfter.rows, [
      { version: 1, status: "published", revision: 1, change_kind: "seed" },
      { version: 2, status: "draft", revision: 1, change_kind: "save" },
    ]);
    const catsAfter = await pool.query<{ count: number }>(
      `SELECT count(*)::int AS count FROM categories WHERE deleted_at IS NULL`,
    );
    assert.equal(catsAfter.rows[0].count, 8);

    // Featured reales: se leen de products is_featured visibles, sin inventar.
    const inserted = await pool.query<{ id: string }>(
      `INSERT INTO products (title, slug, status, is_featured)
       VALUES ('Destacado Real', 'destacado-real', 'active', true)
       RETURNING id`,
    );
    await pool.query(
      `INSERT INTO product_variants (product_id, name, fulfillment_type, price_mode, list_price, is_enabled)
       VALUES ($1, 'Único', 'own_stock', 'fixed', 10, true)`,
      [inserted.rows[0].id],
    );
    const featured = await loadFeaturedProductIds(pool);
    assert.deepEqual(featured, [inserted.rows[0].id]);
  } finally {
    await pool.end();
    await harness.dropEphemeralTestDatabase(dbUrl);
  }
});

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import pg from "pg";
import { DEFAULT_HOME_CONTENT } from "../../data/home-editable";
import type { HomeContent } from "../../data/home-editable.types";
import { seedHomeEditable } from "../../scripts/seed-home-editable.mts";
import {
  getHomeEditorData,
  publishHome,
  restoreHomeVersion,
  saveHomeDraft,
  searchHomeProducts,
} from "../../src/features/admin/data/home";
import type { AdminDeps } from "../../src/features/admin/data/admin-mutation";
import {
  HOME_CONFLICT,
  HOME_INVALID,
  HOME_VERSION_NOT_FOUND,
} from "../../src/lib/errors/codes";
import type { SessionDTO } from "../../src/lib/session/types";

async function setup() {
  if (!process.env.DATABASE_URL_TEST) return null;
  const harness = await import("../../scripts/pg-test-harness.mjs");
  if (!harness.isHappyPathAvailable()) return null;
  const { url } = await harness.createEphemeralTestDatabase("adminhome");
  const pool = new pg.Pool({ connectionString: url, max: 2 });
  await seedHomeEditable(pool);
  const userId = randomUUID();
  await pool.query(
    `INSERT INTO users (id, email, password_hash, role) VALUES ($1, $2, 'x', 'admin')`,
    [userId, `admin-${userId}@test.local`],
  );
  const activeCat = await pool.query<{ id: string }>(
    `INSERT INTO categories (name, slug, status) VALUES ('Activa', 'activa-test', 'active') RETURNING id`,
  );
  const hiddenCat = await pool.query<{ id: string }>(
    `INSERT INTO categories (name, slug, status) VALUES ('Oculta', 'oculta-test', 'hidden') RETURNING id`,
  );
  const deletedCat = await pool.query<{ id: string }>(
    `INSERT INTO categories (name, slug, status, deleted_at) VALUES ('Borrada', 'borrada-test', 'active', now()) RETURNING id`,
  );
  const activeProduct = await pool.query<{ id: string }>(
    `INSERT INTO products (title, slug, status, is_featured)
     VALUES ('Gift Activa', 'gift-activa', 'active', true) RETURNING id`,
  );
  const hiddenProduct = await pool.query<{ id: string }>(
    `INSERT INTO products (title, slug, status) VALUES ('Gift Oculta', 'gift-oculta', 'hidden') RETURNING id`,
  );
  const deletedProduct = await pool.query<{ id: string }>(
    `INSERT INTO products (title, slug, status, deleted_at)
     VALUES ('Gift Borrada', 'gift-borrada', 'active', now()) RETURNING id`,
  );
  const variant = await pool.query<{ id: string }>(
    `INSERT INTO product_variants
       (product_id, name, fulfillment_type, price_mode, list_price, is_enabled,
        price_client_usd_mode, price_client_usd_amount, price_base_usd)
     VALUES ($1, 'v1', 'own_stock', 'fixed', 10, true, 'manual', 10, 10)
     RETURNING id`,
    [activeProduct.rows[0].id],
  );
  const deps = (session: SessionDTO | null): AdminDeps => ({
    getSession: async () => session,
    getIp: async () => "203.0.113.10",
    pool,
    invalidate: () => {},
    securitySink: () => {},
  });
  const admin = deps({ userId, role: "admin" });
  return {
    pool,
    admin,
    userId,
    ids: {
      activeCat: activeCat.rows[0].id,
      hiddenCat: hiddenCat.rows[0].id,
      deletedCat: deletedCat.rows[0].id,
      activeProduct: activeProduct.rows[0].id,
      hiddenProduct: hiddenProduct.rows[0].id,
      deletedProduct: deletedProduct.rows[0].id,
      variant: variant.rows[0].id,
    },
  };
}

function contentWithPromo(productId: string, ribbon: string | null): HomeContent {
  const content = structuredClone(DEFAULT_HOME_CONTENT) as HomeContent;
  const promos = content.sections.find((s) => s.type === "promotions");
  assert.ok(promos && promos.type === "promotions");
  promos.items = [{ id: "promo-test-1", productId, ribbon }];
  return content;
}

test("T-19 DAL admin home: save, audit acotado, publicar atómico y restaurar", async () => {
  const h = await setup();
  if (!h) return;
  try {
    const content = contentWithPromo(h.ids.activeProduct, "Oferta");
    const saved = await saveHomeDraft(h.admin, { content, revision: 1 });
    assert.equal(saved.ok, true, JSON.stringify(saved));
    if (saved.ok) {
      assert.equal(saved.data.revision, 2);
      assert.equal(typeof saved.data.savedAt, "string");
    }
    const savedTwo = await saveHomeDraft(h.admin, { content, revision: 2 });
    assert.equal(savedTwo.ok, true);
    if (savedTwo.ok) assert.equal(savedTwo.data.revision, 3);

    const audit = await h.pool.query(
      `SELECT action, entity_type, before, after FROM audit_log WHERE action = 'home.draft_save' ORDER BY id DESC LIMIT 1`,
    );
    assert.equal(audit.rowCount, 1);
    assert.equal(audit.rows[0].entity_type, "storefront_page");
    const after = audit.rows[0].after as Record<string, unknown>;
    assert.deepEqual(Object.keys(after).sort(), ["contentHash", "revision", "sections", "version"]);
    assert.equal(JSON.stringify(after).includes("Oferta"), false);
    assert.equal(after.sections instanceof Array ? after.sections.length : 0, 4);

    const stale = await saveHomeDraft(h.admin, { content, revision: 1 });
    assert.equal(stale.ok, false);
    if (!stale.ok) assert.equal(stale.error.code, HOME_CONFLICT);
    const auditCount = await h.pool.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM audit_log WHERE action = 'home.draft_save'`,
    );
    assert.equal(auditCount.rows[0].n, 2, "409 no audita");

    const publishedBefore = await h.pool.query<{ version: number }>(
      `SELECT version FROM page_versions WHERE status = 'published'`,
    );
    assert.equal(publishedBefore.rows[0].version, 1);

    const publish = await publishHome(h.admin, { revision: 3 });
    assert.equal(publish.ok, true, JSON.stringify(publish));
    if (publish.ok) {
      assert.deepEqual(publish.data, { publishedVersion: 2, newDraftVersion: 3 });
    }
    const rows = await h.pool.query<{
      version: number;
      status: string;
      revision: number;
      change_kind: string;
    }>(`SELECT version, status, revision, change_kind FROM page_versions ORDER BY version`);
    assert.deepEqual(
      rows.rows.map((row) => ({ version: row.version, status: row.status, revision: row.revision })),
      [
        { version: 1, status: "archived", revision: 1 },
        { version: 2, status: "published", revision: 3 },
        { version: 3, status: "draft", revision: 1 },
      ],
    );
    const pubAudit = await h.pool.query(
      `SELECT before, after FROM audit_log WHERE action = 'home.publish' ORDER BY id DESC LIMIT 1`,
    );
    assert.equal(pubAudit.rowCount, 1);
    assert.equal((pubAudit.rows[0].after as Record<string, unknown>).version, 2);
    assert.equal((pubAudit.rows[0].before as Record<string, unknown>).version, 1);

    // Publicar el draft copia recién creado sin cambios = no-op 409.
    const noop = await publishHome(h.admin, { revision: 1 });
    assert.equal(noop.ok, false);
    if (!noop.ok) assert.equal(noop.error.code, HOME_CONFLICT);

    const originalBefore = await h.pool.query<{ content: unknown }>(
      `SELECT content FROM page_versions WHERE version = 1`,
    );
    const restored = await restoreHomeVersion(h.admin, { version: 1, revision: 1 });
    assert.equal(restored.ok, true, JSON.stringify(restored));
    if (restored.ok) {
      assert.equal(restored.data.restoredFrom, 1);
      assert.equal(restored.data.draftVersion, 4);
    }
    const draft = await h.pool.query<{
      status: string;
      version: number;
      revision: number;
      change_kind: string;
      restored_from_version: number | null;
    }>(
      `SELECT status, version, revision, change_kind, restored_from_version
       FROM page_versions WHERE version = 4`,
    );
    assert.equal(draft.rows[0].status, "draft");
    assert.equal(draft.rows[0].revision, 1);
    assert.equal(draft.rows[0].change_kind, "restore");
    assert.equal(draft.rows[0].restored_from_version, 1);
    const publishedAfter = await h.pool.query<{ version: number }>(
      `SELECT version FROM page_versions WHERE status = 'published'`,
    );
    assert.equal(publishedAfter.rows[0].version, 2, "la publicada no cambia");
    const original = await h.pool.query<{ content: unknown }>(
      `SELECT content FROM page_versions WHERE version = 1`,
    );
    assert.deepEqual(original.rows[0].content, originalBefore.rows[0].content, "histórico inmutable");
    const restoreAudit = await h.pool.query(
      `SELECT after FROM audit_log WHERE action = 'home.restore' ORDER BY id DESC LIMIT 1`,
    );
    assert.equal((restoreAudit.rows[0].after as Record<string, unknown>).restoredFrom, 1);
    assert.equal((restoreAudit.rows[0].after as Record<string, unknown>).newDraftVersion, 4);

    const notFound = await restoreHomeVersion(h.admin, { version: 99, revision: 1 });
    assert.equal(notFound.ok, false);
    if (!notFound.ok) assert.equal(notFound.error.code, HOME_VERSION_NOT_FOUND);
    const staleRestore = await restoreHomeVersion(h.admin, { version: 1, revision: 99 });
    assert.equal(staleRestore.ok, false);
    if (!staleRestore.ok) assert.equal(staleRestore.error.code, HOME_CONFLICT);
  } finally {
    await h.pool.end();
  }
});

test("T-19 DAL admin home: validación de precio/destinos, editor data y búsqueda", async () => {
  const h = await setup();
  if (!h) return;
  try {
    const withPrice = structuredClone(DEFAULT_HOME_CONTENT) as unknown as Record<string, unknown>;
    (withPrice.chrome as Record<string, unknown>).price = 10;
    const badPrice = await saveHomeDraft(h.admin, { content: withPrice, revision: 1 });
    assert.equal(badPrice.ok, false);
    if (!badPrice.ok) {
      assert.equal(badPrice.error.code, HOME_INVALID);
      assert.ok(badPrice.error.fields);
    }

    const deletedContent = contentWithPromo(h.ids.deletedProduct, null);
    const deleted = await saveHomeDraft(h.admin, { content: deletedContent, revision: 1 });
    assert.equal(deleted.ok, false);
    if (!deleted.ok) {
      assert.equal(deleted.error.code, HOME_INVALID);
      assert.deepEqual(deleted.error.fields?.["sections.1.items.0.productId"], ["DESTINATION_DELETED"]);
    }

    const hiddenContent = contentWithPromo(h.ids.hiddenProduct, null);
    hiddenContent.chrome.header.categories = {
      visible: true,
      items: [{ categoryId: h.ids.hiddenCat, icon: "gift", description: "Oculta" }],
    };
    const hidden = await saveHomeDraft(h.admin, { content: hiddenContent, revision: 1 });
    assert.equal(hidden.ok, true, "oculto se permite con aviso");

    const deletedCatContent = structuredClone(DEFAULT_HOME_CONTENT) as HomeContent;
    deletedCatContent.chrome.header.categories = {
      visible: true,
      items: [{ categoryId: h.ids.deletedCat, icon: "gift", description: "Borrada" }],
    };
    const badCat = await saveHomeDraft(h.admin, { content: deletedCatContent, revision: 2 });
    assert.equal(badCat.ok, false);
    if (!badCat.ok) {
      assert.equal(
        badCat.error.fields?.["chrome.header.categories.items.0.categoryId"]?.[0],
        "DESTINATION_DELETED",
      );
    }

    const draftPageContent = structuredClone(DEFAULT_HOME_CONTENT) as HomeContent;
    draftPageContent.chrome.header.menu.push({
      id: "menu-page-draft",
      label: "Página",
      destination: { type: "page", page: "terminos" },
    });
    const draftPage = await saveHomeDraft(h.admin, { content: draftPageContent, revision: 2 });
    assert.equal(draftPage.ok, false);
    if (!draftPage.ok) {
      assert.equal(draftPage.error.fields?.["chrome.header.menu.2.destination"]?.[0], "PAGE_NOT_PUBLISHED");
    }

    const editor = await getHomeEditorData(h.admin);
    assert.equal(editor.ok, true, JSON.stringify(editor));
    if (editor.ok) {
      assert.equal(editor.data.draft?.revision, 2);
      assert.equal(editor.data.published?.version, 1);
      assert.ok(editor.data.versions.some((v) => v.version === 1 && v.status === "published"));
      assert.ok(editor.data.versions.some((v) => v.version === 2 && v.status === "draft"));
      assert.ok(editor.data.categories.some((c) => c.status === "hidden"));
      assert.equal(editor.data.categories.some((c) => c.slug === "borrada-test"), false);
      assert.equal(editor.data.products.length, 1);
      assert.equal(editor.data.products[0].id, h.ids.hiddenProduct);
      assert.equal(editor.data.currency.label, "BOB");
      assert.equal(typeof editor.data.legalWarning, "string");
      assert.equal(editor.data.nextVersion, 3);
    }

    const search = await searchHomeProducts(h.admin, { q: "gift", limit: 20 });
    assert.equal(search.ok, true);
    if (search.ok) {
      const ids = search.data.map((p) => p.id);
      assert.ok(ids.includes(h.ids.activeProduct));
      assert.ok(ids.includes(h.ids.hiddenProduct));
      assert.equal(ids.includes(h.ids.deletedProduct), false);
    }
    const literal = await searchHomeProducts(h.admin, { q: "%%", limit: 20 });
    assert.equal(literal.ok, true);
    if (literal.ok) assert.equal(literal.data.length, 0, "% es literal, no wildcard");
    const invalidSearch = await searchHomeProducts(h.admin, { q: "a", limit: 20 });
    assert.equal(invalidSearch.ok, false);
    if (!invalidSearch.ok) assert.equal(invalidSearch.error.code, HOME_INVALID);
  } finally {
    await h.pool.end();
  }
});

/**
 * S2/S5 — meter/sacar un producto de Ofertas destacadas y publicar en el mismo gesto.
 */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import pg from "pg";
import { HOME_LIMITS } from "../../data/home-editable";
import type { AdminDeps } from "../../src/features/admin/data/admin-mutation";
import { catalogCommands } from "../../src/features/admin/data/catalog-admin-commands";
import {
  getHomeEditorData,
  getHomePromoProductIds,
  saveHomeDraft,
  toggleHomePromoProduct,
} from "../../src/features/admin/data/home";
import { seedHomeEditable } from "../../scripts/seed-home-editable.mts";
import {
  FORBIDDEN,
  HOME_INVALID,
  HOME_PROMO_LIMIT,
  PRODUCT_NOT_FOUND,
  UNAUTHENTICATED,
} from "../../src/lib/errors/codes";
import type { SessionDTO } from "../../src/lib/session/types";

function guardedDeps(session: SessionDTO | null): AdminDeps {
  const touch = async () => {
    throw new Error("DB no debe tocarse para authz/validación");
  };
  return {
    getSession: async () => session,
    getIp: async () => "203.0.113.31",
    pool: { connect: touch as never, query: touch as never },
    invalidate: () => {},
    securitySink: () => {},
  };
}

test("S5: toggle y lectura de ofertas del home exigen admin y no tocan BD", async () => {
  for (const session of [null, { userId: randomUUID(), role: "customer" }, { userId: randomUUID(), role: "reseller" }] as const) {
    const deps = guardedDeps(session);
    const expected = session ? FORBIDDEN : UNAUTHENTICATED;
    for (const result of [
      await toggleHomePromoProduct(deps, { productId: randomUUID(), featured: true }),
      await getHomePromoProductIds(deps),
    ]) {
      assert.equal(result.ok, false);
      if (!result.ok) {
        assert.equal(result.error.code, expected);
        assert.equal(typeof result.error.correlationId, "string");
      }
    }
  }

  const admin = guardedDeps({ userId: randomUUID(), role: "admin" });
  const invalid = await toggleHomePromoProduct(admin, { productId: "nope", featured: true, extra: 1 });
  assert.equal(invalid.ok, false);
  if (!invalid.ok) {
    assert.equal(invalid.error.code, HOME_INVALID);
    assert.ok(invalid.error.fields && Object.keys(invalid.error.fields).length > 0);
  }
});

async function setup() {
  if (!process.env.DATABASE_URL_TEST) return null;
  const harness = await import("../../scripts/pg-test-harness.mjs");
  if (!harness.isHappyPathAvailable()) return null;
  const { url } = await harness.createEphemeralTestDatabase("adminhomepromo");
  const pool = new pg.Pool({ connectionString: url, max: 2 });
  await seedHomeEditable(pool);
  const userId = randomUUID();
  await pool.query(
    `INSERT INTO users (id, email, password_hash, role) VALUES ($1, $2, 'x', 'admin')`,
    [userId, `admin-${userId}@test.local`],
  );
  const deps = (session: SessionDTO | null): AdminDeps => ({
    getSession: async () => session,
    getIp: async () => "203.0.113.32",
    pool,
    invalidate: () => {},
    securitySink: () => {},
  });
  return { pool, admin: deps({ userId, role: "admin" }) };
}

async function seedProduct(pool: pg.Pool, title: string): Promise<string> {
  const inserted = await pool.query<{ id: string }>(
    `INSERT INTO products (title, slug, status) VALUES ($1, $2, 'active') RETURNING id`,
    [title, `promo-${randomUUID().slice(0, 8)}`],
  );
  return inserted.rows[0].id;
}

async function publishedPromoIds(pool: pg.Pool): Promise<string[]> {
  const row = await pool.query<{ content: { sections: Array<{ type: string; items?: Array<{ productId: string }> }> } }>(
    `SELECT content FROM page_versions WHERE status = 'published'`,
  );
  const promotions = row.rows[0]?.content.sections.find((section) => section.type === "promotions");
  return promotions?.items?.map((item) => item.productId) ?? [];
}

test("S2/S5: alta y baja publican el home; tope 12; producto inexistente", async () => {
  const h = await setup();
  if (!h) return;
  try {
    const first = await seedProduct(h.pool, "Oferta uno");
    const added = await toggleHomePromoProduct(h.admin, { productId: first, featured: true });
    assert.equal(added.ok, true, JSON.stringify(added));
    if (added.ok) {
      assert.equal(added.data.featured, true);
      assert.ok(added.data.productIds.includes(first));
    }
    assert.deepEqual(await publishedPromoIds(h.pool), [first]);
    const listed = await getHomePromoProductIds(h.admin);
    assert.equal(listed.ok, true);
    if (listed.ok) assert.deepEqual(listed.data, [first]);

    const featuredFlag = await h.pool.query<{ is_featured: boolean }>(
      `SELECT is_featured FROM products WHERE id = $1`,
      [first],
    );
    assert.equal(featuredFlag.rows[0].is_featured, false, "no usa products.is_featured");

    const audit = await h.pool.query(
      `SELECT action FROM audit_log WHERE action = 'home.promo_toggle' ORDER BY id DESC LIMIT 1`,
    );
    assert.equal(audit.rowCount, 1);

    const removed = await toggleHomePromoProduct(h.admin, { productId: first, featured: false });
    assert.equal(removed.ok, true, JSON.stringify(removed));
    assert.deepEqual(await publishedPromoIds(h.pool), []);

    const missing = await toggleHomePromoProduct(h.admin, {
      productId: randomUUID(),
      featured: true,
    });
    assert.equal(missing.ok, false);
    if (!missing.ok) assert.equal(missing.error.code, PRODUCT_NOT_FOUND);

    const ids: string[] = [];
    for (let i = 0; i < HOME_LIMITS.maxPromoItems; i += 1) {
      const id = await seedProduct(h.pool, `Tope ${i}`);
      ids.push(id);
      const result = await toggleHomePromoProduct(h.admin, { productId: id, featured: true });
      assert.equal(result.ok, true, JSON.stringify(result));
    }
    const extra = await seedProduct(h.pool, "Tope extra");
    const capped = await toggleHomePromoProduct(h.admin, { productId: extra, featured: true });
    assert.equal(capped.ok, false);
    if (!capped.ok) assert.equal(capped.error.code, HOME_PROMO_LIMIT);
    assert.equal((await publishedPromoIds(h.pool)).length, HOME_LIMITS.maxPromoItems);
    assert.equal((await publishedPromoIds(h.pool)).includes(extra), false);

    const editor = await getHomeEditorData(h.admin);
    assert.equal(editor.ok, true);
  } finally {
    await h.pool.end();
  }
});

test("S3: ocultar un producto lo quita de ofertas del home en la misma mutación", async () => {
  const h = await setup();
  if (!h) return;
  try {
    const productId = await seedProduct(h.pool, "Se oculta");
    const added = await toggleHomePromoProduct(h.admin, { productId, featured: true });
    assert.equal(added.ok, true, JSON.stringify(added));
    assert.equal((await publishedPromoIds(h.pool)).includes(productId), true);

    const hidden = await catalogCommands(h.admin).updateProduct({ id: productId, status: "hidden" });
    assert.equal(hidden.ok, true, JSON.stringify(hidden));
    assert.equal((await publishedPromoIds(h.pool)).includes(productId), false);

    const shown = await catalogCommands(h.admin).updateProduct({ id: productId, status: "active" });
    assert.equal(shown.ok, true, JSON.stringify(shown));
    assert.equal((await publishedPromoIds(h.pool)).includes(productId), false);
  } finally {
    await h.pool.end();
  }
});

test("S2: el toggle de la tabla no pisa un borrador del home sin publicar", async () => {
  const h = await setup();
  if (!h) return;
  try {
    const editor = await getHomeEditorData(h.admin);
    assert.equal(editor.ok, true);
    if (!editor.ok || !editor.data.draft) return;
    const draft = structuredClone(editor.data.draft.content);
    const promotions = draft.sections.find((section) => section.type === "promotions");
    assert.ok(promotions && promotions.type === "promotions");
    promotions.subtitle = "BORRADOR-NO-PUBLICADO";
    const saved = await saveHomeDraft(h.admin, {
      content: draft,
      revision: editor.data.draft.revision,
    });
    assert.equal(saved.ok, true, JSON.stringify(saved));

    const productId = await seedProduct(h.pool, "Iso oferta");
    const toggled = await toggleHomePromoProduct(h.admin, {
      productId,
      featured: true,
    });
    assert.equal(toggled.ok, true, JSON.stringify(toggled));

    const published = await h.pool.query<{
      content: { sections: Array<{ type: string; subtitle?: string; items?: Array<{ productId: string }> }> };
    }>(`SELECT content FROM page_versions WHERE status = 'published'`);
    const publishedPromos = published.rows[0]?.content.sections.find(
      (section) => section.type === "promotions",
    );
    assert.equal(publishedPromos?.items?.some((item) => item.productId === productId), true);
    assert.notEqual(publishedPromos?.subtitle, "BORRADOR-NO-PUBLICADO");

    const afterDraft = await h.pool.query<{
      content: { sections: Array<{ type: string; subtitle?: string }> };
    }>(`SELECT content FROM page_versions WHERE status = 'draft'`);
    const draftPromos = afterDraft.rows[0]?.content.sections.find(
      (section) => section.type === "promotions",
    );
    assert.equal(draftPromos?.subtitle, "BORRADOR-NO-PUBLICADO");
  } finally {
    await h.pool.end();
  }
});

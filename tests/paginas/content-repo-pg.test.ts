import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, test } from "node:test";
import type { Pool, PoolClient } from "pg";
import {
  ensureSchemaOnce, isHappyPathAvailable, openHarnessPool, resolveTestDatabaseUrl, withTestTransaction,
} from "../../scripts/pg-test-harness.mjs";
import { PAGE_CONFLICT, PAGE_NOT_FOUND } from "../../src/lib/errors/codes.ts";
import {
  getSnapshot, isSlugLocked, listContentPages, lockPage, readContentPage, readContentPageHistory,
} from "../../src/features/admin/data/content-pages.ts";

const available = isHappyPathAvailable();
let sharedPool: Pool | null = null;
async function testPool(): Promise<Pool> {
  if (!sharedPool) {
    const url = resolveTestDatabaseUrl();
    assert.ok(url);
    ensureSchemaOnce(url);
    sharedPool = await openHarnessPool(url);
  }
  return sharedPool;
}
after(async () => { if (sharedPool) await sharedPool.end(); });

async function seedPage(db: PoolClient, slug: string, html = "") {
  const r = await db.query<{ id: string }>(
    `INSERT INTO content_pages (slug, title, html) VALUES ($1, $2, $3) RETURNING id`,
    [slug, `Título ${slug}`, html]);
  return r.rows[0]!.id;
}

test("U-12 listContentPages pagina 20/p sin HTML y ordena por updated_at", { skip: !available }, async () => {
  await withTestTransaction(await testPool(), async (c) => {
    for (let i = 0; i < 21; i += 1) await seedPage(c, `pagina-lista-${i}`);
    const first = await listContentPages(c, { page: 1 });
    assert.equal(first.total >= 21, true);
    assert.equal(first.pageSize, 20);
    assert.equal(first.items.length, 20);
    assert.equal("html" in first.items[0]!, false);
    const second = await listContentPages(c, { page: 2 });
    assert.equal(second.page, 2);
    assert.equal(second.items.length, first.total - 20);
    const ids = new Set(first.items.map((item) => item.id));
    assert.equal(second.items.some((item) => ids.has(item.id)), false);
    assert.equal(first.items[0]!.statusLabel, "Borrador");
  });
});

test("U-12 readContentPage y history sin HTML, bytes y paginación", { skip: !available }, async () => {
  await withTestTransaction(await testPool(), async (c) => {
    const id = await seedPage(c, "pagina-read", "<p>hola</p>");
    for (let v = 1; v <= 22; v += 1) {
      await c.query(
        `INSERT INTO content_page_versions (page_id, version, title, html, restored_from_version)
         VALUES ($1, $2, $3, $4, $5)`,
        [id, v, `v${v}`, `<p>v${v}</p>`, v === 2 ? 1 : null]);
    }
    const editor = await readContentPage(c, { id });
    assert.ok(editor);
    assert.equal(editor.html, "<p>hola</p>");
    assert.equal(editor.bytes, 11);
    assert.equal(editor.slugLocked, true);
    assert.equal(editor.publishedAt, null);
    assert.equal(await readContentPage(c, { id: randomUUID() }), null);

    const h1 = await readContentPageHistory(c, { id, page: 1 });
    assert.equal(h1.total, 22);
    assert.equal(h1.items.length, 20);
    assert.equal(h1.items[0]!.version, 22);
    assert.equal(h1.items[0]!.bytes, 10);
    assert.equal("html" in h1.items[0]!, false);
    const h2 = await readContentPageHistory(c, { id, page: 2 });
    assert.deepEqual(h2.items.map((i) => i.version), [2, 1]);
    assert.equal(h2.items.some((i) => i.version === 2 && i.restoredFromVersion === 1), true);
  });
});

test("U-12 lockPage: not found, conflict y metadata; snapshot ajeno null", { skip: !available }, async () => {
  await withTestTransaction(await testPool(), async (c) => {
    const id = await seedPage(c, "pagina-lock", "<p>x</p>");
    await assert.rejects(() => lockPage(c, randomUUID(), 1),
      (e: unknown) => e instanceof Error && (e as { code?: string }).code === PAGE_NOT_FOUND);
    await assert.rejects(() => lockPage(c, id, 2),
      (e: unknown) => e instanceof Error && (e as { code?: string }).code === PAGE_CONFLICT);
    const locked = await lockPage(c, id, 1);
    assert.equal(locked.slug, "pagina-lock");
    assert.equal(locked.status, "draft");
    assert.equal(locked.html, "<p>x</p>");
    assert.equal(locked.publishedVersion, null);
    assert.equal(await isSlugLocked(c, locked), false);
    assert.equal(await getSnapshot(c, id, 1), null);

    const other = await seedPage(c, "pagina-otra-lock");
    await c.query(
      `INSERT INTO content_page_versions (page_id, version, title, html) VALUES ($1, 1, 'O', '<p>o</p>')`,
      [other]);
    assert.equal(await getSnapshot(c, id, 1), null);
    assert.ok(await getSnapshot(c, other, 1));
    assert.equal(await isSlugLocked(c, { id: other, status: "draft" }), true);
    assert.equal(await isSlugLocked(c, { id, status: "published" }), true);
  });
});

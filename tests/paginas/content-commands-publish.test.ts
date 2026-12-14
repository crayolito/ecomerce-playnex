import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, test } from "node:test";
import type { Pool, PoolClient } from "pg";
import {
  ensureSchemaOnce, isHappyPathAvailable, openHarnessPool, resolveTestDatabaseUrl, withTestTransaction,
} from "../../scripts/pg-test-harness.mjs";
import {
  CATALOG_UNAVAILABLE, FORBIDDEN, PAGE_NOT_FOUND, PAGE_NOT_PUBLISHED, RATE_LIMITED,
  UNAUTHENTICATED, VALIDATION_FAILED,
} from "../../src/lib/errors/codes.ts";
import { loadPublishedContentPage } from "../../src/features/content-pages/data/published-page.ts";
import { resetRateLimit } from "../../src/lib/rate-limit/memory-rate-limit.ts";
import type { SessionDTO } from "../../src/lib/session/types.ts";
import type { AdminDeps } from "../../src/features/admin/data/admin-mutation.ts";
import { contentPageCommands } from "../../src/features/admin/data/content-pages-commands.ts";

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

function savepointPool(c: PoolClient): AdminDeps["pool"] {
  const wrapper = {
    query: (text: string, params?: unknown[]) => {
      if (text === "BEGIN") return c.query("SAVEPOINT page_cmds");
      if (text === "COMMIT") return c.query("RELEASE SAVEPOINT page_cmds");
      if (text === "ROLLBACK") return c.query("ROLLBACK TO SAVEPOINT page_cmds");
      return c.query(text, params);
    },
    release: () => {},
  };
  return {
    connect: async () => wrapper,
    query: (text: string, params?: unknown[]) => c.query(text, params),
  } as unknown as AdminDeps["pool"];
}

function depsFor(c: PoolClient, session: SessionDTO | null): AdminDeps {
  return {
    getSession: async () => session,
    getIp: async () => null,
    pool: savepointPool(c),
    invalidate: () => {},
    securitySink: () => {},
  };
}

async function seedAdmin(c: PoolClient): Promise<SessionDTO> {
  const userId = randomUUID();
  await c.query(`INSERT INTO users (id, email, password_hash, role) VALUES ($1, $2, 'x', 'admin')`,
    [userId, `admin-${userId}@test.local`]);
  resetRateLimit(`admin:mutation:${userId}`);
  return { userId, role: "admin" };
}

type AuditRow = { action: string; before: Record<string, unknown> | null; after: Record<string, unknown> | null };
async function audits(c: PoolClient, pageId: string): Promise<AuditRow[]> {
  const r = await c.query<AuditRow>(
    `SELECT action, before, after FROM audit_log
      WHERE entity_type = 'content_page' AND entity_id = $1 ORDER BY id`, [pageId]);
  return r.rows;
}

test("U-14 publish crea snapshot versión actual; save posterior no cambia lo público", { skip: !available }, async () => {
  await withTestTransaction(await testPool(), async (c) => {
    const admin = await seedAdmin(c);
    const cmds = contentPageCommands(depsFor(c, admin));
    const page = await cmds.createPage({ title: "T", slug: "publica-uno" });
    assert.ok(page.ok);
    const saved = await cmds.saveDraft({ id: page.data.id, title: "T", html: "<p>v1</p>", expectedVersion: 1 });
    assert.ok(saved.ok);
    const published = await cmds.publish({ id: page.data.id, expectedVersion: 2 });
    assert.ok(published.ok);
    assert.equal(published.data.version, 2);
    assert.equal(published.data.publishedVersion, 2);
    assert.equal(published.data.statusLabel, "Publicada");
    assert.equal(published.data.noop, false);
    assert.equal("html" in published.data, false);
    const snap = await c.query<{ version: number; html: string }>(
      `SELECT version, html FROM content_page_versions WHERE page_id = $1`, [page.data.id]);
    assert.deepEqual(snap.rows, [{ version: 2, html: "<p>v1</p>" }]);
    const pub = await loadPublishedContentPage(c, "publica-uno");
    assert.equal(pub?.html, "<p>v1</p>");
    assert.equal(pub?.version, 2);

    const later = await cmds.saveDraft({ id: page.data.id, title: "T", html: "<p>v2</p>", expectedVersion: 2 });
    assert.ok(later.ok);
    assert.equal(later.data.version, 3);
    assert.equal(later.data.statusLabel, "Cambios sin publicar");
    assert.equal((await loadPublishedContentPage(c, "publica-uno"))?.html, "<p>v1</p>");
    const second = await cmds.publish({ id: page.data.id, expectedVersion: 3 });
    assert.ok(second.ok);
    assert.equal(second.data.publishedVersion, 3);
    assert.equal((await loadPublishedContentPage(c, "publica-uno"))?.html, "<p>v2</p>");
    const audit = (await audits(c, page.data.id)).filter((a) => a.action === "content.page.publish");
    assert.equal(audit.length, 2);
    assert.equal(JSON.stringify(audit).includes("<p>"), false);
  });
});

test("U-14 publish no-op idempotente sin snapshot/audit nuevo y con rate limit", { skip: !available }, async () => {
  await withTestTransaction(await testPool(), async (c) => {
    const admin = await seedAdmin(c);
    const cmds = contentPageCommands(depsFor(c, admin));
    const page = await cmds.createPage({ title: "T", slug: "noop-pagina" });
    assert.ok(page.ok);
    await cmds.saveDraft({ id: page.data.id, title: "T", html: "<p>x</p>", expectedVersion: 1 });
    resetRateLimit(`admin:mutation:${admin.userId}`);
    const first = await cmds.publish({ id: page.data.id, expectedVersion: 2 });
    assert.ok(first.ok);
    for (let i = 0; i < 29; i += 1) {
      const again = await cmds.publish({ id: page.data.id, expectedVersion: 2 });
      assert.ok(again.ok);
      assert.equal(again.data.noop, true);
      assert.equal(again.data.version, 2);
    }
    const limited = await cmds.publish({ id: page.data.id, expectedVersion: 2 });
    assert.equal(limited.ok ? "" : limited.error.code, RATE_LIMITED);
    if (!limited.ok) assert.equal(typeof limited.error.retryAfterSec, "number");
    const snaps = await c.query(`SELECT 1 FROM content_page_versions WHERE page_id = $1`, [page.data.id]);
    assert.equal(snaps.rowCount, 1);
    const audit = (await audits(c, page.data.id)).filter((a) => a.action === "content.page.publish");
    assert.equal(audit.length, 1);
  });
});

test("U-14 publish vacío 422 y fila envenenada se re-sanitiza antes del snapshot", { skip: !available }, async () => {
  await withTestTransaction(await testPool(), async (c) => {
    const admin = await seedAdmin(c);
    const cmds = contentPageCommands(depsFor(c, admin));
    const page = await cmds.createPage({ title: "T", slug: "vacio" });
    assert.ok(page.ok);
    const empty = await cmds.publish({ id: page.data.id, expectedVersion: 1 });
    assert.equal(empty.ok ? "" : empty.error.code, VALIDATION_FAILED);
    if (!empty.ok) assert.deepEqual(empty.error.fields, { html: ["too_small"] });
    await c.query(`UPDATE content_pages SET title = $2, html = '<p>x</p>' WHERE id = $1`, [page.data.id, "\t"]);
    const noTitle = await cmds.publish({ id: page.data.id, expectedVersion: 1 });
    assert.equal(noTitle.ok ? "" : noTitle.error.code, VALIDATION_FAILED);
    if (!noTitle.ok) assert.deepEqual(noTitle.error.fields, { title: ["too_small"] });

    await c.query(
      `UPDATE content_pages SET title = 'T', html = $2 WHERE id = $1`,
      [page.data.id, '<p onclick="alert(1)">Hola<script>alert(2)</script></p>']);
    const poisoned = await cmds.publish({ id: page.data.id, expectedVersion: 1 });
    assert.ok(poisoned.ok);
    const snap = await c.query<{ html: string }>(
      `SELECT html FROM content_page_versions WHERE page_id = $1`, [page.data.id]);
    assert.doesNotMatch(snap.rows[0]!.html, /onclick|script|alert/);
    assert.match(snap.rows[0]!.html, /<p>Hola<\/p>/);
  });
});

test("U-14 unpublish: borrador 409, conserva snapshots y republica nueva versión", { skip: !available }, async () => {
  await withTestTransaction(await testPool(), async (c) => {
    const admin = await seedAdmin(c);
    const cmds = contentPageCommands(depsFor(c, admin));
    const page = await cmds.createPage({ title: "T", slug: "despublica" });
    assert.ok(page.ok);
    const notPub = await cmds.unpublish({ id: page.data.id, expectedVersion: 1 });
    assert.equal(notPub.ok ? "" : notPub.error.code, PAGE_NOT_PUBLISHED);
    await cmds.saveDraft({ id: page.data.id, title: "T", html: "<p>a</p>", expectedVersion: 1 });
    const pub = await cmds.publish({ id: page.data.id, expectedVersion: 2 });
    assert.ok(pub.ok);
    const unpub = await cmds.unpublish({ id: page.data.id, expectedVersion: 2 });
    assert.ok(unpub.ok);
    assert.equal(unpub.data.status, "draft");
    assert.equal(unpub.data.publishedVersion, null);
    assert.equal(unpub.data.version, 3);
    assert.equal(unpub.data.statusLabel, "Borrador");
    assert.equal(await loadPublishedContentPage(c, "despublica"), null);
    const row = await c.query<{ status: string; published_version_id: string | null }>(
      `SELECT status, published_version_id FROM content_pages WHERE id = $1`, [page.data.id]);
    assert.deepEqual(row.rows[0], { status: "draft", published_version_id: null });
    const snaps = await c.query(`SELECT 1 FROM content_page_versions WHERE page_id = $1`, [page.data.id]);
    assert.equal(snaps.rowCount, 1);
    const repub = await cmds.publish({ id: page.data.id, expectedVersion: 3 });
    assert.ok(repub.ok);
    assert.equal(repub.data.version, 3);
    assert.equal(repub.data.publishedVersion, 3);
  });
});

test("U-14 restore copia al borrador sin tocar lo público; valida snapshot y restoredFromVersion", { skip: !available }, async () => {
  await withTestTransaction(await testPool(), async (c) => {
    const admin = await seedAdmin(c);
    const cmds = contentPageCommands(depsFor(c, admin));
    const page = await cmds.createPage({ title: "Original", slug: "restaura" });
    assert.ok(page.ok);
    await cmds.saveDraft({ id: page.data.id, title: "Original", html: "<p>v1</p>", expectedVersion: 1 });
    const pub = await cmds.publish({ id: page.data.id, expectedVersion: 2 });
    assert.ok(pub.ok);
    await cmds.saveDraft({ id: page.data.id, title: "Nuevo", html: "<p>v2</p>", expectedVersion: 2 });
    const restored = await cmds.restore({ id: page.data.id, version: 2, expectedVersion: 3 });
    assert.ok(restored.ok);
    assert.equal(restored.data.version, 4);
    assert.equal(restored.data.restoredFromVersion, 2);
    assert.equal(restored.data.statusLabel, "Cambios sin publicar");
    assert.equal((await loadPublishedContentPage(c, "restaura"))?.html, "<p>v1</p>");
    const draft = await c.query<{ title: string; html: string }>(
      `SELECT title, html FROM content_pages WHERE id = $1`, [page.data.id]);
    assert.deepEqual(draft.rows[0], { title: "Original", html: "<p>v1</p>" });

    const other = await cmds.createPage({ title: "O", slug: "otra-restaura" });
    assert.ok(other.ok);
    const foreign = await cmds.restore({ id: other.data.id, version: 2, expectedVersion: 1 });
    assert.equal(foreign.ok ? "" : foreign.error.code, PAGE_NOT_FOUND);
    const badMeta = await cmds.publish({ id: page.data.id, expectedVersion: 4, restoredFromVersion: 99 });
    assert.equal(badMeta.ok ? "" : badMeta.error.code, VALIDATION_FAILED);
    if (!badMeta.ok) assert.deepEqual(badMeta.error.fields, { restoredFromVersion: ["not_found"] });
    const repub = await cmds.publish({ id: page.data.id, expectedVersion: 4, restoredFromVersion: 2 });
    assert.ok(repub.ok);
    const meta = await c.query<{ restored_from_version: number | null }>(
      `SELECT restored_from_version FROM content_page_versions WHERE page_id = $1 AND version = 4`, [page.data.id]);
    assert.equal(meta.rows[0]!.restored_from_version, 2);
    const restoreAudit = (await audits(c, page.data.id)).find((a) => a.action === "content.page.restore");
    assert.ok(restoreAudit);
    assert.equal(JSON.stringify(restoreAudit).includes("<p>"), false);
  });
});

test("U-14 audit fallido revierte publish; authz 401/403 en comandos", { skip: !available }, async () => {
  await withTestTransaction(await testPool(), async (c) => {
    const admin = await seedAdmin(c);
    const cmds = contentPageCommands(depsFor(c, admin));
    const page = await cmds.createPage({ title: "T", slug: "audit-falla" });
    assert.ok(page.ok);
    await cmds.saveDraft({ id: page.data.id, title: "T", html: "<p>x</p>", expectedVersion: 1 });
    await c.query(`
      CREATE FUNCTION test_fail_pub_audit() RETURNS trigger AS $$ BEGIN RAISE EXCEPTION 'audit forzado'; END; $$ LANGUAGE plpgsql;
      CREATE TRIGGER trg_test_fail_pub_audit BEFORE INSERT ON audit_log
        FOR EACH ROW EXECUTE FUNCTION test_fail_pub_audit();`);
    const failed = await cmds.publish({ id: page.data.id, expectedVersion: 2 });
    assert.equal(failed.ok ? "" : failed.error.code, CATALOG_UNAVAILABLE);
    const row = await c.query<{ status: string }>(`SELECT status FROM content_pages WHERE id = $1`, [page.data.id]);
    assert.equal(row.rows[0]!.status, "draft");
    const snaps = await c.query(`SELECT 1 FROM content_page_versions WHERE page_id = $1`, [page.data.id]);
    assert.equal(snaps.rowCount, 0);

    const anon = contentPageCommands({
      ...depsFor(c, null), pool: { connect: () => { throw new Error("no db"); } } as unknown as AdminDeps["pool"],
    });
    const customer = contentPageCommands({
      ...depsFor(c, { userId: randomUUID(), role: "customer" }),
      pool: { connect: () => { throw new Error("no db"); } } as unknown as AdminDeps["pool"],
    });
    for (const [cmd, code] of [[anon.publish, UNAUTHENTICATED], [customer.publish, FORBIDDEN]] as const) {
      const r = await cmd({ id: page.data.id, expectedVersion: 2 });
      assert.equal(r.ok ? "" : r.error.code, code);
    }
    const anonUnpub = await anon.unpublish({ id: page.data.id, expectedVersion: 2 });
    const custUnpub = await customer.unpublish({ id: page.data.id, expectedVersion: 2 });
    assert.equal(anonUnpub.ok ? "" : anonUnpub.error.code, UNAUTHENTICATED);
    assert.equal(custUnpub.ok ? "" : custUnpub.error.code, FORBIDDEN);
    const anonRestore = await anon.restore({ id: page.data.id, version: 1, expectedVersion: 2 });
    const custRestore = await customer.restore({ id: page.data.id, version: 1, expectedVersion: 2 });
    assert.equal(anonRestore.ok ? "" : anonRestore.error.code, UNAUTHENTICATED);
    assert.equal(custRestore.ok ? "" : custRestore.error.code, FORBIDDEN);
  });
});

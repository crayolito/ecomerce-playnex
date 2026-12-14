import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { after, test } from "node:test";
import type { Pool, PoolClient } from "pg";
import {
  ensureSchemaOnce, isHappyPathAvailable, openHarnessPool, resolveTestDatabaseUrl, withTestTransaction,
} from "../../scripts/pg-test-harness.mjs";
import {
  CATALOG_UNAVAILABLE, CONTENT_HTML_TOO_LARGE, PAGE_CONFLICT, PAGE_SLUG_IMMUTABLE,
  PAGE_SLUG_RESERVED, PAGE_SLUG_TAKEN, VALIDATION_FAILED,
} from "../../src/lib/errors/codes.ts";
import { PAGE_HTML_MAX_BYTES } from "../../src/lib/html/constants.ts";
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

async function seedPublished(c: PoolClient, pageId: string, actorId: string, history = true) {
  let snapshotId: string | null = null;
  if (history) {
    const snap = await c.query<{ id: string }>(
      `INSERT INTO content_page_versions (page_id, version, title, html, created_by)
       VALUES ($1, 1, 'T', '<p>viejo</p>', $2) RETURNING id`, [pageId, actorId]);
    snapshotId = snap.rows[0]!.id;
  }
  await c.query(
    `UPDATE content_pages SET status = 'published', published_version_id = $2, version = 1 WHERE id = $1`,
    [pageId, snapshotId]);
  return snapshotId;
}

test("U-13 create: borrador v1, audit sin HTML, reservado/inválido/duplicado y strict", { skip: !available }, async () => {
  await withTestTransaction(await testPool(), async (c) => {
    const admin = await seedAdmin(c);
    const cmds = contentPageCommands(depsFor(c, admin));
    const created = await cmds.createPage({ title: "  Términos  ", slug: "terminos-ok" });
    assert.ok(created.ok);
    assert.equal(created.data.version, 1);
    assert.equal(created.data.title, "Términos");
    assert.equal(created.data.status, "draft");
    assert.equal(created.data.html, "");
    assert.equal(created.data.slugLocked, false);
    const rows = await audits(c, created.data.id);
    assert.equal(rows.length, 1);
    assert.equal(rows[0]!.action, "content.page.create");
    assert.equal(rows[0]!.before, null);
    assert.deepEqual(Object.keys(rows[0]!.after!).sort(),
      ["htmlBytes", "htmlSha256", "publishedVersion", "slug", "status", "title", "version"]);
    assert.equal(rows[0]!.after!.htmlBytes, 0);

    const reserved = await cmds.createPage({ title: "T", slug: "admin" });
    assert.equal(reserved.ok ? "" : reserved.error.code, PAGE_SLUG_RESERVED);
    const invalid = await cmds.createPage({ title: "T", slug: "Mayus" });
    assert.equal(invalid.ok ? "" : invalid.error.code, VALIDATION_FAILED);
    if (!invalid.ok) assert.deepEqual(invalid.error.fields, { slug: ["invalid_format"] });
    const mass = await cmds.createPage({ title: "T", slug: "masivo", status: "published" });
    assert.equal(mass.ok ? "" : mass.error.code, VALIDATION_FAILED);
    const dup = await cmds.createPage({ title: "Otro", slug: "terminos-ok" });
    assert.equal(dup.ok ? "" : dup.error.code, PAGE_SLUG_TAKEN);
  });
});

test("U-13 saveDraft sanitiza corpus, persiste HTML limpio y audita sin HTML", { skip: !available }, async () => {
  await withTestTransaction(await testPool(), async (c) => {
    const admin = await seedAdmin(c);
    const cmds = contentPageCommands(depsFor(c, admin));
    const created = await cmds.createPage({ title: "T", slug: "sanitiza" });
    assert.ok(created.ok);
    const dirty = '<h1 onclick="x">Hola<script>alert(1)</script></h1>' +
      '<img src="javascript:alert(1)" onerror="x"><a href="javascript:alert(2)">link</a>' +
      '<iframe src="x"></iframe><style>p{}</style><form><input></form>';
    const saved = await cmds.saveDraft({ id: created.data.id, title: "T2", html: dirty, expectedVersion: 1 });
    assert.ok(saved.ok);
    assert.equal(saved.data.version, 2);
    assert.equal(saved.data.bytes, Buffer.byteLength(saved.data.html, "utf8"));
    assert.doesNotMatch(saved.data.html, /script|onclick|onerror|javascript:|iframe|<style|<form|<input/i);
    assert.match(saved.data.html, /<h2>Hola<\/h2>/);
    assert.match(saved.data.html, /<a>link<\/a>/);
    const db = await c.query<{ html: string; title: string; version: number }>(
      `SELECT html, title, version FROM content_pages WHERE id = $1`, [created.data.id]);
    assert.equal(db.rows[0]!.html, saved.data.html);
    assert.equal(db.rows[0]!.title, "T2");
    assert.equal(db.rows[0]!.version, 2);
    const audit = (await audits(c, created.data.id)).find((a) => a.action === "content.page.save_draft");
    assert.ok(audit);
    assert.equal(audit.after!.htmlSha256, auditMetaSha(saved.data.html));
    assert.equal(JSON.stringify(audit).includes("<h2>"), false);
    assert.equal(JSON.stringify(audit).includes("script"), false);
  });
});

function auditMetaSha(html: string): string {
  return createHash("sha256").update(html, "utf8").digest("hex");
}

test("U-13 límites exactos sin escritura, idempotencia y PAGE_CONFLICT", { skip: !available }, async () => {
  await withTestTransaction(await testPool(), async (c) => {
    const admin = await seedAdmin(c);
    const cmds = contentPageCommands(depsFor(c, admin));
    const created = await cmds.createPage({ title: "T", slug: "limites" });
    assert.ok(created.ok);
    const max = "a".repeat(PAGE_HTML_MAX_BYTES);
    const over = await cmds.saveDraft({ id: created.data.id, title: "T", html: max + "a", expectedVersion: 1 });
    assert.equal(over.ok ? "" : over.error.code, CONTENT_HTML_TOO_LARGE);
    const intact = await c.query<{ version: number; html: string }>(
      `SELECT version, html FROM content_pages WHERE id = $1`, [created.data.id]);
    assert.deepEqual(intact.rows[0], { version: 1, html: "" });

    const first = await cmds.saveDraft({ id: created.data.id, title: "T", html: max, expectedVersion: 1 });
    assert.ok(first.ok);
    assert.equal(first.data.bytes, PAGE_HTML_MAX_BYTES);
    const second = await cmds.saveDraft({ id: created.data.id, title: "T", html: max, expectedVersion: 2 });
    assert.ok(second.ok);
    assert.equal(second.data.version, 3);
    assert.equal(second.data.html, first.data.html);
    const conflict = await cmds.saveDraft({ id: created.data.id, title: "T", html: "<p>x</p>", expectedVersion: 2 });
    assert.equal(conflict.ok ? "" : conflict.error.code, PAGE_CONFLICT);
  });
});

test("U-13 slug: borrador renombra; publicado o con historial es inmutable", { skip: !available }, async () => {
  await withTestTransaction(await testPool(), async (c) => {
    const admin = await seedAdmin(c);
    const cmds = contentPageCommands(depsFor(c, admin));
    const a = await cmds.createPage({ title: "A", slug: "pagina-uno" });
    const b = await cmds.createPage({ title: "B", slug: "otra-pagina" });
    assert.ok(a.ok && b.ok);
    const renamed = await cmds.saveDraft({ id: a.data.id, title: "A", slug: "pagina-dos", html: "", expectedVersion: 1 });
    assert.ok(renamed.ok);
    assert.equal(renamed.data.slug, "pagina-dos");
    const reserved = await cmds.saveDraft({ id: a.data.id, title: "A", slug: "login", html: "", expectedVersion: 2 });
    assert.equal(reserved.ok ? "" : reserved.error.code, PAGE_SLUG_RESERVED);
    assert.ok(b.ok);
    const taken = await cmds.saveDraft({ id: a.data.id, title: "A", slug: "otra-pagina", html: "", expectedVersion: 2 });
    assert.equal(taken.ok ? "" : taken.error.code, PAGE_SLUG_TAKEN);

    const pub = await cmds.createPage({ title: "P", slug: "publicada" });
    assert.ok(pub.ok);
    await seedPublished(c, pub.data.id, admin.userId, true);
    const imm1 = await cmds.saveDraft({ id: pub.data.id, title: "P", slug: "renombrada", html: "", expectedVersion: 1 });
    assert.equal(imm1.ok ? "" : imm1.error.code, PAGE_SLUG_IMMUTABLE);

    const unpub = await cmds.createPage({ title: "U", slug: "con-historial" });
    assert.ok(unpub.ok);
    await seedPublished(c, unpub.data.id, admin.userId, true);
    await c.query(`UPDATE content_pages SET status = 'draft', published_version_id = NULL, version = 2 WHERE id = $1`,
      [unpub.data.id]);
    const imm2 = await cmds.saveDraft({ id: unpub.data.id, title: "U", slug: "otro-nombre", html: "", expectedVersion: 2 });
    assert.equal(imm2.ok ? "" : imm2.error.code, PAGE_SLUG_IMMUTABLE);
  });
});

test("U-13 save sobre publicada sube versión sin tocar snapshot; audit fallido revierte", { skip: !available }, async () => {
  await withTestTransaction(await testPool(), async (c) => {
    const admin = await seedAdmin(c);
    const cmds = contentPageCommands(depsFor(c, admin));
    const page = await cmds.createPage({ title: "P", slug: "edita-publicada" });
    assert.ok(page.ok);
    const snapId = await seedPublished(c, page.data.id, admin.userId, true);
    const saved = await cmds.saveDraft({ id: page.data.id, title: "Nuevo", html: "<p>nuevo</p>", expectedVersion: 1 });
    assert.ok(saved.ok);
    assert.equal(saved.data.version, 2);
    assert.equal(saved.data.publishedVersion, 1);
    assert.equal(saved.data.statusLabel, "Cambios sin publicar");
    assert.equal(saved.data.slugLocked, true);
    const snap = await c.query<{ html: string }>(`SELECT html FROM content_page_versions WHERE id = $1`, [snapId]);
    assert.equal(snap.rows[0]!.html, "<p>viejo</p>");

    await c.query(`
      CREATE FUNCTION test_fail_page_audit() RETURNS trigger AS $$ BEGIN RAISE EXCEPTION 'audit forzado'; END; $$ LANGUAGE plpgsql;
      CREATE TRIGGER trg_test_fail_page_audit BEFORE INSERT ON audit_log
        FOR EACH ROW EXECUTE FUNCTION test_fail_page_audit();`);
    const failed = await cmds.saveDraft({ id: page.data.id, title: "No", html: "<p>no</p>", expectedVersion: 2 });
    assert.equal(failed.ok ? "" : failed.error.code, CATALOG_UNAVAILABLE);
    const cur = await c.query<{ title: string; html: string; version: number }>(
      `SELECT title, html, version FROM content_pages WHERE id = $1`, [page.data.id]);
    assert.deepEqual(cur.rows[0], { title: "Nuevo", html: "<p>nuevo</p>", version: 2 });
  });
});

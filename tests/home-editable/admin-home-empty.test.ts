import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import pg from "pg";
import { DEFAULT_HOME_CONTENT } from "../../data/home-editable";
import type { HomeContent } from "../../data/home-editable.types";
import { publishHome, saveHomeDraft } from "../../src/features/admin/data/home";
import type { AdminDeps } from "../../src/features/admin/data/admin-mutation";
import { HOME_CONFLICT } from "../../src/lib/errors/codes";
import type { SessionDTO } from "../../src/lib/session/types";

async function setup(options: { withPublished?: boolean } = {}) {
  if (!process.env.DATABASE_URL_TEST) return null;
  const harness = await import("../../scripts/pg-test-harness.mjs");
  if (!harness.isHappyPathAvailable()) return null;
  const { url } = await harness.createEphemeralTestDatabase("adminhomeempty");
  const pool = new pg.Pool({ connectionString: url, max: 1 });
  const userId = randomUUID();
  await pool.query(
    `INSERT INTO users (id, email, password_hash, role) VALUES ($1, $2, 'x', 'admin')`,
    [userId, `admin-${userId}@test.local`],
  );
  const session: SessionDTO = { userId, role: "admin" };
  const deps: AdminDeps = {
    getSession: async () => session,
    getIp: async () => "203.0.113.12",
    pool,
    invalidate: () => {},
    securitySink: () => {},
  };
  if (options.withPublished) {
    const page = await pool.query<{ id: string }>(
      `SELECT id::text AS id FROM storefront_pages WHERE slug = 'home'`,
    );
    const content = structuredClone(DEFAULT_HOME_CONTENT) as HomeContent;
    content.chrome.header.promo = null;
    await pool.query(
      `INSERT INTO page_versions
         (page_id, version, status, schema_version, content, created_by, published_at, change_kind, revision)
       VALUES ($1, 1, 'published', 1, $2::jsonb, $3, now(), 'seed', 1)`,
      [page.rows[0]!.id, JSON.stringify(content), userId],
    );
  }
  return { pool, deps, userId };
}

test("home sin versiones: guardar borrador crea el borrador inicial y devuelve revisión 2", async () => {
  const h = await setup();
  if (!h) return;
  try {
    const content = structuredClone(DEFAULT_HOME_CONTENT) as HomeContent;
    content.chrome.header.promo = null;
    const result = await saveHomeDraft(h.deps, { content, revision: 1 });
    assert.equal(result.ok, true);
    if (result.ok) assert.equal(result.data.revision, 2);
    const rows = await h.pool.query<{ version: number; status: string; revision: number }>(
      `SELECT version, status, revision FROM page_versions ORDER BY version`,
    );
    assert.deepEqual(rows.rows, [{ version: 1, status: "draft", revision: 2 }]);
  } finally {
    await h.pool.end();
  }
});

test("home sin versiones: publicar con revisión 1 crea desde DEFAULT_HOME_CONTENT y publica", async () => {
  const h = await setup();
  if (!h) return;
  try {
    const result = await publishHome(h.deps, { revision: 1 });
    assert.equal(result.ok, true);
    if (result.ok) {
      assert.equal(result.data.publishedVersion, 1);
      assert.equal(result.data.newDraftVersion, 2);
    }
    const rows = await h.pool.query<{
      version: number;
      status: string;
      revision: number;
      content: unknown;
    }>(
      `SELECT version, status, revision, content FROM page_versions ORDER BY version`,
    );
    assert.equal(rows.rows.length, 2);
    assert.equal(rows.rows[0]!.status, "published");
    assert.equal(rows.rows[1]!.status, "draft");
    assert.equal(rows.rows[1]!.revision, 1);
    const parsed = rows.rows[0]!.content as HomeContent;
    assert.equal(parsed.schemaVersion, DEFAULT_HOME_CONTENT.schemaVersion);
  } finally {
    await h.pool.end();
  }
});

test("home con publicada sin borrador: publicar crea borrador desde la publicada y publica", async () => {
  const h = await setup({ withPublished: true });
  if (!h) return;
  try {
    const before = await h.pool.query<{ content: unknown }>(
      `SELECT content FROM page_versions WHERE status = 'published'`,
    );
    const result = await publishHome(h.deps, { revision: 1 });
    assert.equal(result.ok, true);
    if (result.ok) assert.equal(result.data.publishedVersion, 2);
    const rows = await h.pool.query<{
      version: number;
      status: string;
      content: unknown;
    }>(`SELECT version, status, content FROM page_versions ORDER BY version`);
    const live = rows.rows.find((r) => r.status === "published");
    assert.ok(live);
    assert.deepEqual(live!.content, before.rows[0]!.content);
  } finally {
    await h.pool.end();
  }
});

test("home sin borrador: revisión distinta de 1 sigue siendo HOME_CONFLICT", async () => {
  const h = await setup();
  if (!h) return;
  try {
    const content = structuredClone(DEFAULT_HOME_CONTENT) as HomeContent;
    const save = await saveHomeDraft(h.deps, { content, revision: 5 });
    assert.equal(save.ok, false);
    if (!save.ok) assert.equal(save.error.code, HOME_CONFLICT);
    const publish = await publishHome(h.deps, { revision: 5 });
    assert.equal(publish.ok, false);
    if (!publish.ok) assert.equal(publish.error.code, HOME_CONFLICT);
    const count = await h.pool.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM page_versions`,
    );
    assert.equal(count.rows[0]!.n, 0);
  } finally {
    await h.pool.end();
  }
});

import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import {
  isHappyPathAvailable,
  resolveTestDatabaseUrl,
  withTestTransaction,
  openHarnessPool,
} from "../../scripts/pg-test-harness.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const migrationsDir = join(root, "db/migrations");
const migrationFile =
  readdirSync(migrationsDir).find((f) => /_content_pages\.sql$/.test(f)) ?? "";
const migrationPath = join(migrationsDir, migrationFile);
async function getPool() {
  const url = resolveTestDatabaseUrl();
  assert.ok(url, "DATABASE_URL_TEST requerido");
  return openHarnessPool(url);
}

async function expectReject(
  client: { query: (sql: string, params?: unknown[]) => Promise<unknown> },
  sql: string,
  params: unknown[],
  pattern?: RegExp,
) {
  await client.query("SAVEPOINT sp_reject");
  const pending = client.query(sql, params);
  if (pattern) await assert.rejects(pending, pattern);
  else await assert.rejects(pending);
  await client.query("ROLLBACK TO SAVEPOINT sp_reject");
}

test("U-06 estático: DDL, checks, FK circular, trigger, grants y down", () => {
  assert.ok(migrationFile.endsWith("_content_pages.sql"));
  assert.equal(existsSync(migrationPath), true);
  const sql = readFileSync(migrationPath, "utf8");
  const [up, down] = sql.split("-- migrate:down");
  assert.ok(up && down);
  assert.match(up, /CREATE TABLE content_pages/);
  assert.match(up, /CREATE TABLE content_page_versions/);
  assert.match(up, /slug ~ '\^\[a-z0-9\]\+\(\?:-\[a-z0-9\]\+\)\*\$/);
  assert.match(up, /char_length\(slug\) BETWEEN 1 AND 80/);
  assert.match(up, /char_length\(btrim\(title\)\) BETWEEN 1 AND 200/);
  assert.match(up, /octet_length\(html\) <= 131072/);
  assert.match(up, /status IN \('draft', 'published'\)/);
  assert.match(up, /version >= 1/);
  assert.match(up, /uq_content_pages_slug UNIQUE \(slug\)/);
  assert.match(up, /ck_content_pages_published_pointer/);
  assert.match(up, /uq_content_page_versions UNIQUE \(page_id, version\)/);
  assert.match(up, /fk_content_pages_published_version/);
  assert.match(up, /ON DELETE RESTRICT/);
  assert.match(up, /trg_content_pages_updated_at/);
  assert.match(up, /trg_content_page_versions_append_only/);
  assert.match(up, /EXECUTE FUNCTION forbid_mutation\(\)/);
  assert.match(up, /ADD COLUMN description_html text NULL/);
  assert.match(up, /octet_length\(description_html\) <= 20480/);
  assert.match(up, /ix_content_page_versions_history/);
  assert.match(up, /ix_content_pages_status/);
  for (const role of ["playnex_app_prod", "playnex_app_qa"]) {
    assert.match(up, new RegExp(`GRANT SELECT, INSERT, UPDATE ON TABLE content_pages\\s+TO ${role}`));
    assert.match(up, new RegExp(`GRANT SELECT, INSERT\\s+ON TABLE content_page_versions TO ${role}`));
  }
  assert.doesNotMatch(up, /GRANT[^;]*DELETE[^;]*content_page/i);
  assert.match(down, /DROP CONSTRAINT IF EXISTS fk_content_pages_published_version/);
  assert.match(down, /DROP TABLE IF EXISTS content_page_versions/);
  assert.match(down, /DROP TABLE IF EXISTS content_pages/);
  assert.match(down, /DROP COLUMN IF EXISTS description_html/);
  const downSql = down.split("\n").filter((line) => !line.trim().startsWith("--")).join("\n");
  assert.doesNotMatch(downSql, /DROP TABLE[^;]*(?:storefront_pages|\bpage_versions\b)/);
  assert.match(down, /dump/i);
});

test("U-06 PG: CHECKs, UNIQUE, FK RESTRICT y trigger append-only", async (t) => {
  if (!isHappyPathAvailable()) {
    console.log("SCHEMA_CMS_GATED: sin DATABASE_URL_TEST");
    t.skip("PG no disponible");
    return;
  }
  const pool = await getPool();
  try {
    await withTestTransaction(pool, async (client) => {
      const inserted = await client.query<{ id: string }>(
        `INSERT INTO content_pages (slug, title, html, status, version)
         VALUES ('pagina-prueba', 'Título', '<p>hola</p>', 'draft', 1) RETURNING id`,
      );
      const pageId = inserted.rows[0]!.id;

      await expectReject(
        client,
        `INSERT INTO content_pages (slug, title) VALUES ('Pagina-Mal', 'x')`,
        [],
        /content_pages_slug_check/,
      );
      await expectReject(
        client,
        `INSERT INTO content_pages (slug, title) VALUES ('pagina-con-acento-á', 'x')`,
        [],
        /content_pages_slug_check/,
      );
      await expectReject(
        client,
        `INSERT INTO content_pages (slug, title) VALUES ('', 'x')`,
        [],
        /content_pages_slug_check/,
      );
      await expectReject(
        client,
        `INSERT INTO content_pages (slug, title) VALUES ($1, 'x')`,
        ["a".repeat(81)],
        /content_pages_slug_check/,
      );
      await expectReject(
        client,
        `INSERT INTO content_pages (slug, title) VALUES ('titulo-vacio', '   ')`,
        [],
        /content_pages_title_check/,
      );
      await expectReject(
        client,
        `INSERT INTO content_pages (slug, title) VALUES ('titulo-largo', $1)`,
        ["a".repeat(201)],
        /content_pages_title_check/,
      );
      await expectReject(
        client,
        `INSERT INTO content_pages (slug, title) VALUES ('pagina-prueba', 'dup')`,
        [],
        /uq_content_pages_slug|duplicate key/,
      );
      await expectReject(
        client,
        `INSERT INTO content_pages (slug, title, version) VALUES ('version-cero', 'x', 0)`,
        [],
        /content_pages_version_check/,
      );
      await expectReject(
        client,
        `INSERT INTO content_pages (slug, title, status) VALUES ('estado-malo', 'x', 'archived')`,
        [],
        /content_pages_status_check/,
      );
      await expectReject(
        client,
        `UPDATE content_pages SET status = 'published' WHERE id = $1`,
        [pageId],
        /ck_content_pages_published_pointer/,
      );
      await expectReject(
        client,
        `INSERT INTO content_pages (slug, title, html) VALUES ('html-grande', 'x', $1)`,
        ["a".repeat(131_073)],
        /content_pages_html_check/,
      );
      const boundary = await client.query(
        `INSERT INTO content_pages (slug, title, html) VALUES ('html-limite', 'x', $1) RETURNING id`,
        ["a".repeat(131_072)],
      );
      assert.equal(boundary.rowCount, 1);

      const version = await client.query<{ id: string }>(
        `INSERT INTO content_page_versions (page_id, version, title, html)
         VALUES ($1, 1, 'Título', '<p>hola</p>') RETURNING id`,
        [pageId],
      );
      const versionId = version.rows[0]!.id;
      await expectReject(
        client,
        `INSERT INTO content_page_versions (page_id, version, title, html)
         VALUES ($1, 1, 'dup', 'x')`,
        [pageId],
        /uq_content_page_versions|duplicate key/,
      );
      await expectReject(
        client,
        `INSERT INTO content_page_versions (page_id, version, title, html)
         VALUES ($1, 0, 'x', 'x')`,
        [pageId],
        /content_page_versions_version_check/,
      );
      await expectReject(
        client,
        `INSERT INTO content_page_versions (page_id, version, title, html)
         VALUES ($1, 2, '   ', 'x')`,
        [pageId],
        /content_page_versions_title_check/,
      );
      await expectReject(
        client,
        `INSERT INTO content_page_versions (page_id, version, title, html)
         VALUES ($1, 3, 'x', $2)`,
        [pageId, "a".repeat(131_073)],
        /content_page_versions_html_check/,
      );
      await expectReject(
        client,
        `UPDATE content_page_versions SET title = 'mutado' WHERE id = $1`,
        [versionId],
        /append-only/,
      );
      await expectReject(
        client,
        `DELETE FROM content_page_versions WHERE id = $1`,
        [versionId],
        /append-only/,
      );
      await expectReject(
        client,
        `DELETE FROM content_pages WHERE id = $1`,
        [pageId],
        /foreign key|content_page_versions_page_id_fkey/,
      );
      await expectReject(
        client,
        `UPDATE content_pages SET status = 'published', published_version_id = '00000000-0000-0000-0000-000000000000' WHERE id = $1`,
        [pageId],
        /foreign key|fk_content_pages_published_version/,
      );
      await client.query(
        `UPDATE content_pages SET status = 'published', published_version_id = $1 WHERE id = $2`,
        [versionId, pageId],
      );

      await client.query(
        `INSERT INTO products (title, slug, description_html) VALUES ('p0', 'prod-0', NULL)`,
      );
      await client.query(
        `INSERT INTO products (title, slug, description_html) VALUES ('p1', 'prod-1', $1)`,
        ["a".repeat(20_480)],
      );
      await expectReject(
        client,
        `INSERT INTO products (title, slug, description_html) VALUES ('p2', 'prod-2', $1)`,
        ["a".repeat(20_481)],
        /products_description_html_check/,
      );
    });
  } finally {
    await pool.end();
  }
});


test("U-06 volcados canónicos idénticos byte a byte", () => {
  const canonical = readFileSync(join(root, ".cursor/skills/database/schema/schema.sql"));
  const mirror = readFileSync(join(root, "db/schema.sql"));
  assert.ok(canonical.equals(mirror), "db/schema.sql y el esquema del skill deben ser idénticos");
  const text = canonical.toString("utf8");
  assert.match(text, /CREATE TABLE public\.content_pages/);
  assert.match(text, /CREATE TABLE public\.content_page_versions/);
  assert.match(text, /description_html text,/);
  assert.match(text, /products_description_html_check/);
});

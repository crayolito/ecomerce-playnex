import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { Pool } from "pg";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const migrationPath = join(root, "db/migrations/0027_home_editable.sql");
const canonicalSchema = join(
  root,
  ".cursor/skills/database/schema/schema.sql",
);
const mirrorSchema = join(root, "db/schema.sql");

test("T-04 estático: migración aditiva, sin datos, sin DROP/TRUNCATE en up y rollback documentado", () => {
  const sql = readFileSync(migrationPath, "utf8");
  const [up, down] = sql.split("-- migrate:down");
  assert.ok(up && down, "faltan marcadores migrate");
  assert.match(up, /ADD COLUMN revision integer NOT NULL DEFAULT 1/);
  assert.match(up, /ADD COLUMN change_kind text NOT NULL DEFAULT 'save'/);
  assert.match(up, /ADD COLUMN restored_from_version integer NULL/);
  assert.match(up, /page_versions_revision_check CHECK \(revision > 0\)/);
  assert.match(
    up,
    /page_versions_change_kind_check[\s\S]*?'seed', 'save', 'publish', 'restore'/,
  );
  assert.match(
    up,
    /page_versions_restored_from_check[\s\S]*?restored_from_version IS NULL OR restored_from_version > 0/,
  );
  const upWithoutComments = up
    .split("\n")
    .filter((line) => !line.trim().startsWith("--"))
    .join("\n");
  assert.doesNotMatch(upWithoutComments, /\b(DROP|TRUNCATE|DELETE|INSERT|UPDATE)\b/i);
  assert.match(down, /dump previo/i);
  assert.match(down, /DROP COLUMN IF EXISTS revision/);

  const canonical = readFileSync(canonicalSchema, "utf8");
  const mirror = readFileSync(mirrorSchema, "utf8");
  assert.equal(canonical, mirror, "schema.sql canónico y espejo deben ser idénticos");
  assert.match(canonical, /revision integer DEFAULT 1 NOT NULL/);
  assert.match(canonical, /change_kind text DEFAULT 'save'::text NOT NULL/);
  assert.match(canonical, /restored_from_version integer/);
  assert.match(canonical, /\('0027'\)/);
});

test("T-04 PG: columnas, defaults, checks y round-trip de una fila existente", async (t) => {
  const url = process.env.DATABASE_URL_TEST;
  if (!url) {
    t.skip("DATABASE_URL_TEST ausente");
    return;
  }
  const pool = new Pool({ connectionString: url, max: 1 });
  try {
    const cols = await pool.query<{
      column_name: string;
      column_default: string | null;
      is_nullable: string;
    }>(
      `SELECT column_name, column_default, is_nullable
       FROM information_schema.columns
       WHERE table_schema='public' AND table_name='page_versions'
         AND column_name IN ('revision','change_kind','restored_from_version')
       ORDER BY column_name`,
    );
    assert.deepEqual(
      cols.rows.map((r) => r.column_name),
      ["change_kind", "restored_from_version", "revision"],
    );
    assert.equal(cols.rows.every((r) => r.is_nullable === "NO" || r.column_name === "restored_from_version"), true);

    const checks = await pool.query<{ conname: string }>(
      `SELECT conname FROM pg_constraint
       WHERE conrelid='public.page_versions'::regclass
         AND conname IN ('page_versions_revision_check','page_versions_change_kind_check','page_versions_restored_from_check')`,
    );
    assert.equal(checks.rowCount, 3);

    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const existing = await client.query<{ revision: number; change_kind: string; restored_from_version: number | null }>(
        `SELECT revision, change_kind, restored_from_version FROM page_versions LIMIT 1`,
      );
      if (existing.rowCount === 0) {
        await client.query(
          `INSERT INTO page_versions (page_id, version, status, content, published_at)
           SELECT p.id, 1, 'published', '{"sections":[]}'::jsonb, now()
           FROM storefront_pages p WHERE p.slug='home'`,
        );
      }
      const defaults = await client.query<{ revision: number; change_kind: string; restored_from_version: number | null }>(
        `SELECT revision, change_kind, restored_from_version FROM page_versions LIMIT 1`,
      );
      assert.equal(defaults.rows[0]?.revision, 1);
      assert.equal(defaults.rows[0]?.change_kind, "save");
      assert.equal(defaults.rows[0]?.restored_from_version, null);

      await client.query("SAVEPOINT sp_bad");
      await assert.rejects(
        () =>
          client.query(
            `INSERT INTO page_versions (page_id, version, status, content, published_at, revision)
             SELECT p.id, 99, 'archived', '{}'::jsonb, NULL, 0 FROM storefront_pages p WHERE p.slug='home'`,
          ),
        /page_versions_revision_check/,
      );
      await client.query("ROLLBACK TO SAVEPOINT sp_bad");

      await client.query("SAVEPOINT sp_bad2");
      await assert.rejects(
        () =>
          client.query(
            `INSERT INTO page_versions (page_id, version, status, content, published_at, change_kind)
             SELECT p.id, 99, 'archived', '{}'::jsonb, NULL, 'inventado' FROM storefront_pages p WHERE p.slug='home'`,
          ),
        /page_versions_change_kind_check/,
      );
      await client.query("ROLLBACK TO SAVEPOINT sp_bad2");
      await client.query("ROLLBACK");
    } finally {
      client.release();
    }
  } finally {
    await pool.end();
  }
});

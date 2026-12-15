import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { Pool } from "pg";
import {
  createEphemeralTestDatabase,
  dropEphemeralTestDatabase,
  isHappyPathAvailable,
} from "../../scripts/pg-test-harness.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const migrationsDir = join(root, "db/migrations");
const canonicalSchemaPath = join(root, ".cursor/skills/database/schema/schema.sql");
const mirrorSchemaPath = join(root, "db/schema.sql");

function runDbmate(url: string, command: "up" | "down") {
  return spawnSync(process.execPath, ["scripts/dbmate.mjs", command], {
    cwd: root,
    env: { ...process.env, DATABASE_URL: url, DBMATE_DATABASE_URL: url },
    encoding: "utf8",
  });
}

const migrationFiles = readdirSync(migrationsDir)
  .filter((name) => /^\d{4}_.+\.sql$/.test(name))
  .sort();
const themeFile = migrationFiles.find((name) => /^\d{4}_site_theme\.sql$/.test(name));
assert.ok(themeFile, "falta la migración NNNN_site_theme.sql");
const themeNumber = themeFile.slice(0, 4);

test("A1: migración de tema numerada y única, con up/down y contrato exacto", () => {
  const numbers = migrationFiles.map((name) => name.slice(0, 4));
  assert.equal(new Set(numbers).size, numbers.length, "números de migración duplicados");
  const themeNumbers = migrationFiles
    .filter((name) => /^\d{4}_site_theme\.sql$/.test(name))
    .map((name) => name.slice(0, 4));
  assert.equal(themeNumbers.length, 1, "debe existir exactamente una migración *_site_theme.sql");
  assert.equal(themeNumber, themeNumbers[0], "el número de la migración de tema no cambia");
  const later = migrationFiles.filter((name) => name.slice(0, 4) > themeNumber);
  assert.ok(
    later.every((name) => !/_site_theme\.sql$/.test(name)),
    "no debe haber otra migración de tema posterior",
  );

  const sql = readFileSync(join(migrationsDir, themeFile), "utf8");
  const [up, down] = sql.split("-- migrate:down");
  assert.ok(up && down, "faltan marcadores -- migrate:up / -- migrate:down");
  assert.match(up, /CREATE TABLE site_theme \(/);
  assert.match(up, /CREATE TABLE site_theme_versions \(/);
  assert.match(up, /id\s+boolean PRIMARY KEY DEFAULT true CHECK \(id\)/);
  for (const token of [
    "brand",
    "bg",
    "surface",
    "text",
    "muted",
    "action",
    "success",
    "warning",
    "danger",
  ]) {
    assert.match(
      up,
      new RegExp(`color_${token}\\s+text NOT NULL CHECK \\(color_${token}\\s+~ '\\^#\\[0-9a-f\\]\\{6\\}\\$'\\)`),
      `falta CHECK hex de color_${token}`,
    );
  }
  assert.equal(up.includes("color_action_text"), false, "action-text no se persiste");
  assert.match(up, /font_key\s+text NOT NULL CHECK \(font_key IN \('sora','inter','manrope'\)\)/);
  assert.match(up, /is_active\s+boolean NOT NULL DEFAULT true/);
  assert.match(up, /version\s+integer NOT NULL DEFAULT 1 CHECK \(version >= 1\)/);
  assert.match(up, /updated_by\s+uuid REFERENCES users\(id\) ON DELETE SET NULL/);
  assert.match(up, /UNIQUE \(version\)/);
  assert.match(up, /change_kind\s+text NOT NULL CHECK \(change_kind IN \('publish','restore','reset'\)\)/);
  assert.match(up, /CHECK \(\(change_kind = 'restore'\) = \(restored_from_version IS NOT NULL\)\)/);
  assert.match(up, /restored_from_version IS NULL OR restored_from_version < version/);
  assert.match(
    up,
    /CREATE TRIGGER trg_site_theme_versions_append_only\s+BEFORE UPDATE OR DELETE ON site_theme_versions\s+FOR EACH ROW EXECUTE FUNCTION forbid_mutation\(\)/,
  );
  assert.match(up, /GRANT SELECT, INSERT, UPDATE ON TABLE site_theme\s+TO playnex_app_prod/);
  assert.match(up, /GRANT SELECT, INSERT\s+ON TABLE site_theme_versions\s+TO playnex_app_prod/);
  assert.match(up, /GRANT SELECT, INSERT, UPDATE ON TABLE site_theme\s+TO playnex_app_qa/);
  assert.match(up, /GRANT SELECT, INSERT\s+ON TABLE site_theme_versions\s+TO playnex_app_qa/);
  assert.doesNotMatch(up, /GRANT[^;]*DELETE[^;]*ON TABLE site_theme/i, "sin DELETE en grants");
  assert.match(down, /dump previo/i);
  assert.match(down, /DROP TABLE IF EXISTS site_theme_versions;/);
  assert.match(down, /DROP TABLE IF EXISTS site_theme;/);
});

test("A2: schema.sql canónico y espejo contienen tablas, trigger, CHECKs y versión migrada", () => {
  const canonical = readFileSync(canonicalSchemaPath, "utf8");
  const mirror = readFileSync(mirrorSchemaPath, "utf8");
  assert.equal(canonical, mirror, "schema.sql canónico y espejo deben ser idénticos");
  assert.match(canonical, /CREATE TABLE public\.site_theme \(/);
  assert.match(canonical, /CREATE TABLE public\.site_theme_versions \(/);
  assert.match(canonical, /CREATE TRIGGER trg_site_theme_versions_append_only/);
  assert.match(canonical, /site_theme_color_action_check/);
  assert.match(canonical, /ck_site_theme_versions_restore/);
  assert.match(canonical, /ck_site_theme_versions_restore_prev/);
  assert.match(canonical, /uq_site_theme_versions_version/);
  assert.match(canonical, new RegExp(`\\('${themeNumber}'\\)`));
});

test("A3: dbmate up idempotente, CHECKs/trigger en PG y down elimina ambas tablas", async (t) => {
  if (!process.env.DATABASE_URL_TEST || !isHappyPathAvailable()) {
    t.skip("DATABASE_URL_TEST ausente o no elegible");
    return;
  }
  const ephemeral = await createEphemeralTestDatabase("theme_schema", { bootstrap: true });
  try {
    const upAgain = runDbmate(ephemeral.url, "up");
    assert.equal(upAgain.status, 0, `${upAgain.stdout}\n${upAgain.stderr}`);

    const pool = new Pool({ connectionString: ephemeral.url, max: 1 });
    try {
      const cols = await pool.query<{ column_name: string }>(
        `SELECT column_name FROM information_schema.columns
         WHERE table_schema='public' AND table_name='site_theme'
           AND column_name = 'color_action_text'`,
      );
      assert.equal(cols.rowCount, 0);

      await pool.query(
        `INSERT INTO site_theme
           (color_brand, color_bg, color_surface, color_text, color_muted,
            color_action, color_success, color_warning, color_danger, font_key)
         VALUES ('#000295','#0b0f19','#151c2b','#ffffff','#94aeb8',
                 '#2563eb','#34d399','#fbbf24','#f87171','sora')`,
      );
      await assert.rejects(
        () =>
          pool.query(
            `INSERT INTO site_theme
               (color_brand, color_bg, color_surface, color_text, color_muted,
                color_action, color_success, color_warning, color_danger, font_key)
             VALUES ('#000;background:url(//evil)','#0b0f19','#151c2b','#ffffff','#94aeb8',
                     '#2563eb','#34d399','#fbbf24','#f87171','sora')`,
          ),
        /site_theme_color_brand_check/,
      );
      await assert.rejects(
        () =>
          pool.query(
            `INSERT INTO site_theme
               (color_brand, color_bg, color_surface, color_text, color_muted,
                color_action, color_success, color_warning, color_danger, font_key)
             VALUES ('#000295','#0b0f19','#151c2b','#ffffff','#94aeb8',
                     '#2563eb','#34d399','#fbbf24','#f87171','roboto')`,
          ),
        /site_theme_font_key_check/,
      );
      await pool.query(
        `INSERT INTO site_theme_versions
           (version, color_brand, color_bg, color_surface, color_text, color_muted,
            color_action, color_success, color_warning, color_danger, font_key,
            change_kind, restored_from_version)
         VALUES (1, '#000295','#0b0f19','#151c2b','#ffffff','#94aeb8',
                 '#2563eb','#34d399','#fbbf24','#f87171','sora','publish', NULL)`,
      );
      await assert.rejects(
        () => pool.query(`UPDATE site_theme_versions SET font_key = 'inter' WHERE version = 1`),
        /append-only/,
      );
      await assert.rejects(
        () => pool.query(`DELETE FROM site_theme_versions WHERE version = 1`),
        /append-only/,
      );
      await assert.rejects(
        () =>
          pool.query(
            `INSERT INTO site_theme_versions
               (version, color_brand, color_bg, color_surface, color_text, color_muted,
                color_action, color_success, color_warning, color_danger, font_key,
                change_kind, restored_from_version)
             VALUES (2, '#000295','#0b0f19','#151c2b','#ffffff','#94aeb8',
                     '#2563eb','#34d399','#fbbf24','#f87171','sora','restore', NULL)`,
          ),
        /ck_site_theme_versions_restore/,
      );
    } finally {
      await pool.end();
    }

    const laterMigrations = migrationFiles.filter((name) => name.slice(0, 4) > themeNumber);
    for (let i = 0; i <= laterMigrations.length; i++) {
      const down = runDbmate(ephemeral.url, "down");
      assert.equal(down.status, 0, `${down.stdout}\n${down.stderr}`);
    }
    const checkPool = new Pool({ connectionString: ephemeral.url, max: 1 });
    try {
      const tables = await checkPool.query<{ t: string | null; v: string | null }>(
        `SELECT to_regclass('public.site_theme')::text AS t,
                to_regclass('public.site_theme_versions')::text AS v`,
      );
      assert.equal(tables.rows[0]?.t, null);
      assert.equal(tables.rows[0]?.v, null);
    } finally {
      await checkPool.end();
    }
  } finally {
    await dropEphemeralTestDatabase(ephemeral.url);
  }
});

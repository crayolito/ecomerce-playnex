import assert from "node:assert/strict";
import { spawnSync, type SpawnSyncReturns } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import pg from "pg";
import {
  assertAllowedTestDsn,
  assertLocalTestDbUrl,
  createEphemeralTestDatabase,
  dropEphemeralTestDatabase,
  isHappyPathAvailable,
  resolveTestDatabaseUrl,
} from "../../scripts/pg-test-harness.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const migrationPath = join(root, "db/migrations/0003_catalogo_precios.sql");

const SLOT_COLUMNS = [
  "price_client_bob_mode",
  "price_client_bob_amount",
  "price_client_bob_margin_pct",
  "price_client_usd_mode",
  "price_client_usd_amount",
  "price_client_usd_margin_pct",
  "price_reseller_bob_mode",
  "price_reseller_bob_amount",
  "price_reseller_bob_margin_pct",
  "price_reseller_usd_mode",
  "price_reseller_usd_amount",
  "price_reseller_usd_margin_pct",
] as const;

function withSslDisable(url: string): string {
  const u = new URL(url);
  if (!u.searchParams.has("sslmode")) u.searchParams.set("sslmode", "disable");
  return u.toString();
}

function dbmate(cmd: string, url: string): SpawnSyncReturns<string> {
  return spawnSync(process.execPath, [join(root, "scripts/dbmate.mjs"), cmd], {
    cwd: root,
    env: { ...process.env, DATABASE_URL: url, DBMATE_DATABASE_URL: url, PATH: process.env.PATH },
    encoding: "utf8",
  });
}

test("AC-M0 archivo 0003 aditivo", () => {
  assert.equal(existsSync(migrationPath), true);
  const sql = readFileSync(migrationPath, "utf8");
  assert.match(sql, /price_client_bob_mode/);
  assert.match(sql, /price_reseller_usd_margin_pct/);
  assert.match(sql, /migrate:down/);
  assert.doesNotMatch(sql, /\bDROP\s+(TABLE|FUNCTION)\b/i);
  assert.doesNotMatch(sql, /DROP\s+COLUMN\s+list_price/i);
  assert.doesNotMatch(sql, /DROP\s+FUNCTION\s+.*unit_price/i);
  assert.doesNotMatch(sql, /CREATE\s+OR\s+REPLACE\s+.*v_variant_availability/i);
});

test("AC-M0 apply/assert/rollback gated playnex_test", async (t) => {
  if (!isHappyPathAvailable()) {
    console.log("MIGRATION_0003_GATED: sin playnex_test");
    t.skip("playnex_test no disponible");
    return;
  }
  const base = resolveTestDatabaseUrl();
  assert.ok(base);
  assertAllowedTestDsn(base);
  assertLocalTestDbUrl(base);
  const { url: rawUrl } = await createEphemeralTestDatabase("mig0003");
  try {
    const url = withSslDisable(rawUrl);

    const up = dbmate("up", url);
    assert.equal(up.status, 0, up.stderr || up.stdout);

    const pool = new pg.Pool({ connectionString: url, max: 1 });
    try {
      const cols = await pool.query<{ column_name: string }>(
        `SELECT column_name
         FROM information_schema.columns
         WHERE table_schema = 'public' AND table_name = 'product_variants'
           AND column_name = ANY($1::text[])
         ORDER BY column_name`,
        [SLOT_COLUMNS],
      );
      assert.equal(cols.rowCount, SLOT_COLUMNS.length);

      const listPrice = await pool.query<{ exists: boolean }>(
        `SELECT EXISTS (
           SELECT 1 FROM information_schema.columns
           WHERE table_schema = 'public' AND table_name = 'product_variants'
             AND column_name = 'list_price'
         ) AS exists`,
      );
      assert.equal(listPrice.rows[0]?.exists, true);

      // 0043 (contract) drops legacy unit_price; 0003's additive guarantee is checked statically above.
      const unitPrice = await pool.query<{ exists: boolean }>(
        `SELECT EXISTS (
           SELECT 1 FROM pg_proc p
           JOIN pg_namespace n ON n.oid = p.pronamespace
           WHERE n.nspname = 'public' AND p.proname = 'unit_price'
         ) AS exists`,
      );
      assert.equal(unitPrice.rows[0]?.exists, false);

      const backfill = await pool.query<{ ok: boolean }>(
        `SELECT NOT EXISTS (
           SELECT 1 FROM product_variants
           WHERE price_client_bob_amount IS DISTINCT FROM list_price
              OR price_reseller_bob_amount IS DISTINCT FROM list_price
              OR price_client_bob_mode <> 'manual'
              OR price_reseller_bob_mode <> 'manual'
         ) AS ok`,
      );
      assert.equal(backfill.rows[0]?.ok, true);

      const usdEmpty = await pool.query<{ ok: boolean }>(
        `SELECT NOT EXISTS (
           SELECT 1 FROM product_variants
           WHERE price_client_usd_amount IS NOT NULL
              OR price_reseller_usd_amount IS NOT NULL
         ) AS ok`,
      );
      assert.equal(usdEmpty.rows[0]?.ok, true);
    } finally {
      await pool.end();
    }

    const down = dbmate("down", url);
    assert.equal(down.status, 0, down.stderr || down.stdout);
    const up2 = dbmate("up", url);
    assert.equal(up2.status, 0, up2.stderr || up2.stdout);
  } finally {
    await dropEphemeralTestDatabase(rawUrl);
  }
});

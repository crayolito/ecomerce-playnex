/**
 * AC-MIG — 0004_checkout.sql (archivo + schema gated; sin down destructivo si ya aplicada).
 * node --import ./scripts/stub-server-only.mjs --experimental-strip-types --test tests/checkout/migration-0004.test.ts
 */
import assert from "node:assert/strict";
import { spawnSync, type SpawnSyncReturns } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import pg from "pg";
import {
  CAPTCHA_FAILED,
  CURRENCY_METHOD_MISMATCH,
  ERROR_HTTP_STATUS,
  FX_RATE_MISSING,
} from "../../src/lib/errors/codes.ts";
import {
  assertAllowedTestDsn,
  assertLocalTestDbUrl,
  createEphemeralTestDatabase,
  dropEphemeralTestDatabase,
  isHappyPathAvailable,
  resolveTestDatabaseUrl,
} from "../../scripts/pg-test-harness.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const migrationPath = join(root, "db/migrations/0004_checkout.sql");
const inputSchemaPath = join(
  root,
  "src/features/product-detail/lib/input-schema.ts",
);

function withSslDisable(url: string): string {
  const u = new URL(url);
  if (!u.searchParams.has("sslmode")) u.searchParams.set("sslmode", "disable");
  return u.toString();
}

function dbmate(cmd: string, url: string): SpawnSyncReturns<string> {
  return spawnSync(process.execPath, [join(root, "scripts/dbmate.mjs"), cmd], {
    cwd: root,
    env: {
      ...process.env,
      DATABASE_URL: url,
      DBMATE_DATABASE_URL: url,
      PATH: process.env.PATH,
    },
    encoding: "utf8",
  });
}

test("U0 codes: CAPTCHA_FAILED + CURRENCY_METHOD_MISMATCH + FX_RATE_MISSING", () => {
  assert.equal(CAPTCHA_FAILED, "CAPTCHA_FAILED");
  assert.equal(CURRENCY_METHOD_MISMATCH, "CURRENCY_METHOD_MISMATCH");
  assert.equal(FX_RATE_MISSING, "FX_RATE_MISSING");
  assert.equal(ERROR_HTTP_STATUS[CAPTCHA_FAILED], 422);
  assert.equal(ERROR_HTTP_STATUS[CURRENCY_METHOD_MISMATCH], 422);
  assert.equal(ERROR_HTTP_STATUS[FX_RATE_MISSING], 503);
});

test("U0 input-schema.v1 presente (Catálogo)", () => {
  assert.equal(existsSync(inputSchemaPath), true);
  const src = readFileSync(inputSchemaPath, "utf8");
  assert.match(src, /inputSchemaV1/);
  assert.match(src, /INPUT_SCHEMA_MAX_FIELDS/);
});

test("AC-MIG archivo 0004 aditivo y coherente", () => {
  assert.equal(existsSync(migrationPath), true);
  const sql = readFileSync(migrationPath, "utf8");
  assert.match(sql, /migrate:up/);
  assert.match(sql, /migrate:down/);
  assert.match(sql, /ck_orders_currency/);
  assert.match(sql, /price_audience/);
  assert.match(sql, /fx_rate_to_bob/);
  assert.match(sql, /idempotency_keys/);
  assert.match(sql, /ix_orders_guest_email/);
  assert.match(sql, /uq_conversations_one_open_order_issue/);
  assert.match(sql, /falta tasa USD/);
  assert.doesNotMatch(sql, /\bDROP\s+TABLE\s+order_items\b/i);
  assert.doesNotMatch(sql, /DROP\s+COLUMN\s+list_price/i);
  assert.doesNotMatch(sql, /0003_checkout/);
});

test("AC-MIG status/assert gated playnex_test (sin down destructivo)", async (t) => {
  if (!isHappyPathAvailable()) {
    console.log("MIGRATION_0004_GATED: sin playnex_test");
    t.skip("playnex_test no disponible");
    return;
  }
  const base = resolveTestDatabaseUrl();
  assert.ok(base);
  assertAllowedTestDsn(base);
  assertLocalTestDbUrl(base);
  const { url: rawUrl } = await createEphemeralTestDatabase("mig0004");
  try {
    const url = withSslDisable(rawUrl);

    const status = dbmate("status", url);
    assert.equal(status.status, 0, status.stderr || status.stdout);
    const statusOut = `${status.stdout}\n${status.stderr}`;
    assert.match(statusOut, /0004/);

    // Idempotente si ya aplicada: up no debe re-ejecutar ni fallar.
    const up = dbmate("up", url);
    assert.equal(up.status, 0, up.stderr || up.stdout);

    const pool = new pg.Pool({ connectionString: url, max: 1 });
    try {
      const mig = await pool.query<{ version: string }>(
        `SELECT version FROM schema_migrations WHERE version = '0004'`,
      );
      assert.equal(mig.rowCount, 1);

      const cols = await pool.query<{ column_name: string }>(
        `SELECT column_name
         FROM information_schema.columns
         WHERE table_schema = 'public' AND table_name = 'orders'
           AND column_name = ANY($1::text[])
         ORDER BY column_name`,
        [["fx_rate_to_bob", "price_audience"]],
      );
      assert.equal(cols.rowCount, 2);

      const currencyCk = await pool.query<{ ok: boolean }>(
        `SELECT EXISTS (
           SELECT 1 FROM pg_constraint
           WHERE conname = 'ck_orders_currency'
             AND contype = 'c'
             AND conrelid = 'public.orders'::regclass
         ) AS ok`,
      );
      assert.equal(currencyCk.rows[0]?.ok, true);

      const fxCk = await pool.query<{ ok: boolean }>(
        `SELECT EXISTS (
           SELECT 1 FROM pg_constraint
           WHERE conname = 'ck_orders_fx_rate_to_bob'
             AND contype = 'c'
             AND conrelid = 'public.orders'::regclass
         ) AS ok`,
      );
      assert.equal(fxCk.rows[0]?.ok, true);

      const idem = await pool.query<{ ok: boolean }>(
        `SELECT EXISTS (
           SELECT 1 FROM information_schema.tables
           WHERE table_schema = 'public' AND table_name = 'idempotency_keys'
         ) AS ok`,
      );
      assert.equal(idem.rows[0]?.ok, true);

      const guestIx = await pool.query<{ ok: boolean }>(
        `SELECT EXISTS (
           SELECT 1 FROM pg_indexes
           WHERE schemaname = 'public' AND indexname = 'ix_orders_guest_email'
         ) AS ok`,
      );
      assert.equal(guestIx.rows[0]?.ok, true);

      const issueIx = await pool.query<{ ok: boolean }>(
        `SELECT EXISTS (
           SELECT 1 FROM pg_indexes
           WHERE schemaname = 'public'
             AND indexname = 'uq_conversations_one_open_order_issue'
         ) AS ok`,
      );
      assert.equal(issueIx.rows[0]?.ok, true);
    } finally {
      await pool.end();
    }
  } finally {
    await dropEphemeralTestDatabase(rawUrl);
  }
});

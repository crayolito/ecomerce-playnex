/**
 * Migración `0052_fraud_settings_usd_thresholds.sql` — umbrales USD del
 * antifraude de pedidos, backfill desde la última tasa publicada, CHECK de
 * habilitación y `down` seguro sin tocar columnas BOB.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { after, test } from "node:test";
import type { Pool, PoolClient } from "pg";
import {
  ensureSchemaOnce,
  isHappyPathAvailable,
  openHarnessPool,
  resolveTestDatabaseUrl,
  withTestTransaction,
} from "../../scripts/pg-test-harness.mjs";

const root = process.cwd();
const migrationSql = readFileSync(
  join(root, "db/migrations/0052_fraud_settings_usd_thresholds.sql"),
  "utf8",
);
const canonicalSchema = readFileSync(join(root, "db/schema.sql"), "utf8");
const UP = migrationSql.split("-- migrate:down")[0] ?? "";
const DOWN = migrationSql.split("-- migrate:down")[1] ?? "";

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

after(async () => {
  if (sharedPool) await sharedPool.end();
});

const dbTest = isHappyPathAvailable() ? test : test.skip;

test("0052: archivo y dump incluyen columnas USD, backfill y down seguro", () => {
  assert.match(UP, /high_value_threshold_usd/);
  assert.match(UP, /manual_review_threshold_usd/);
  assert.match(UP, /exchange_rates/);
  assert.match(UP, /round\(/);
  assert.match(DOWN, /DROP CONSTRAINT IF EXISTS ck_fraud_enable_thresholds/);
  assert.doesNotMatch(DOWN, /\bCASCADE\b/i);
  assert.doesNotMatch(UP, /DROP\s+COLUMN/i);
  assert.doesNotMatch(UP, /\bTRUNCATE\b/i);
  for (const token of [
    "high_value_threshold_usd numeric(14,2)",
    "manual_review_threshold_usd numeric(14,2)",
    "fraud_settings_high_value_threshold_usd_check",
    "fraud_settings_manual_review_threshold_usd_check",
    "('0052')",
  ]) {
    assert.ok(canonicalSchema.includes(token), `falta en schema.sql: ${token}`);
  }
});

dbTest("0052: up es idempotente y backfillea con la última tasa (half-up a centavos)", async () => {
  const pool = await testPool();
  await withTestTransaction(pool, async (client: PoolClient) => {
    const rateRow = await client.query<{ rate: string }>(
      `SELECT rate::text AS rate FROM exchange_rates
       WHERE base_currency = 'USD' AND quote_currency = 'BOB'
       ORDER BY created_at DESC, id DESC LIMIT 1`,
    );
    const rate = rateRow.rows[0]?.rate;
    assert.ok(rate, "playnex_test necesita una tasa USD→BOB publicada");

    await client.query(
      `UPDATE fraud_settings
       SET enabled = false,
           high_value_threshold_usd = NULL,
           manual_review_threshold_usd = NULL,
           high_value_threshold_bob = 501.00,
           manual_review_threshold_bob = 2001.00
       WHERE id = true`,
    );
    const expected = await client.query<{ high: string; manual: string }>(
      `SELECT round(501.00 / $1::numeric, 2)::text AS high,
              round(2001.00 / $1::numeric, 2)::text AS manual`,
      [rate],
    );

    await client.query(UP);
    const row = await client.query<{ high: string | null; manual: string | null }>(
      `SELECT high_value_threshold_usd::text AS high,
              manual_review_threshold_usd::text AS manual
       FROM fraud_settings WHERE id = true`,
    );
    assert.equal(row.rows[0]?.high, expected.rows[0]?.high);
    assert.equal(row.rows[0]?.manual, expected.rows[0]?.manual);

    // Un segundo up no sobrescribe valores ya cargados.
    await client.query(
      `UPDATE fraud_settings SET high_value_threshold_usd = 123.45 WHERE id = true`,
    );
    await client.query(UP);
    const again = await client.query<{ high: string | null }>(
      `SELECT high_value_threshold_usd::text AS high FROM fraud_settings WHERE id = true`,
    );
    assert.equal(again.rows[0]?.high, "123.45");
  });
});

dbTest("0052: sin tasa los umbrales USD quedan NULL y el CHECK no rompe una fila habilitada existente", async () => {
  const pool = await testPool();
  await withTestTransaction(pool, async (client: PoolClient) => {
    await client.query(
      `ALTER TABLE fraud_settings DROP CONSTRAINT IF EXISTS ck_fraud_enable_thresholds`,
    );
    await client.query(
      `UPDATE fraud_settings
       SET enabled = true,
           high_value_threshold_bob = 500,
           manual_review_threshold_bob = 2000,
           high_value_threshold_usd = NULL,
           manual_review_threshold_usd = NULL
       WHERE id = true`,
    );
    await client.query(`ALTER TABLE exchange_rates DISABLE TRIGGER trg_exchange_rates_append_only`);
    await client.query(`DELETE FROM exchange_rates`);
    await client.query(UP);

    const row = await client.query<{
      enabled: boolean;
      high: string | null;
      manual: string | null;
    }>(
      `SELECT enabled, high_value_threshold_usd::text AS high,
              manual_review_threshold_usd::text AS manual
       FROM fraud_settings WHERE id = true`,
    );
    assert.equal(row.rows[0]?.enabled, true);
    assert.equal(row.rows[0]?.high, null);
    assert.equal(row.rows[0]?.manual, null);

    const constraint = await client.query<{ convalidated: boolean }>(
      `SELECT convalidated FROM pg_constraint
       WHERE conrelid = 'public.fraud_settings'::regclass
         AND conname = 'ck_fraud_enable_thresholds'`,
    );
    assert.equal(constraint.rows[0]?.convalidated, false);

    // Un UPDATE posterior ya queda sujeto al CHECK nuevo.
    await client.query("SAVEPOINT sp_enable_usd");
    await assert.rejects(
      () => client.query(`UPDATE fraud_settings SET delay_minutes = 30 WHERE id = true`),
      /ck_fraud_enable_thresholds/,
    );
    await client.query("ROLLBACK TO SAVEPOINT sp_enable_usd");
  });
});

dbTest("0052: CHECK exige umbrales USD válidos al habilitar y conserva bandas", async () => {
  const pool = await testPool();
  await withTestTransaction(pool, async (client: PoolClient) => {
    await client.query("SAVEPOINT sp_enable");
    await client.query(
      `UPDATE fraud_settings
       SET enabled = false,
           high_value_threshold_usd = NULL,
           manual_review_threshold_usd = NULL
       WHERE id = true`,
    );
    await assert.rejects(
      () => client.query(`UPDATE fraud_settings SET enabled = true WHERE id = true`),
      /ck_fraud_enable_thresholds/,
    );
    await client.query("ROLLBACK TO SAVEPOINT sp_enable");

    await client.query("SAVEPOINT sp_inverted");
    await assert.rejects(
      () =>
        client.query(
          `UPDATE fraud_settings
           SET enabled = true, high_value_threshold_usd = 500, manual_review_threshold_usd = 100
           WHERE id = true`,
        ),
      /ck_fraud_enable_thresholds/,
    );
    await client.query("ROLLBACK TO SAVEPOINT sp_inverted");

    await client.query(
      `UPDATE fraud_settings
       SET enabled = false,
           high_value_threshold_usd = 500, manual_review_threshold_usd = 500
       WHERE id = true`,
    );
    const enabled = await client.query<{ enabled: boolean }>(
      `UPDATE fraud_settings SET enabled = true WHERE id = true RETURNING enabled`,
    );
    assert.equal(enabled.rows[0]?.enabled, true);
  });
});

dbTest("0052: down se niega si una fila habilitada quedaría sin umbrales BOB válidos", async () => {
  const pool = await testPool();
  await withTestTransaction(pool, async (client: PoolClient) => {
    await client.query(
      `UPDATE fraud_settings
       SET enabled = true,
           high_value_threshold_usd = 100,
           manual_review_threshold_usd = 200,
           high_value_threshold_bob = NULL,
           manual_review_threshold_bob = NULL
       WHERE id = true`,
    );
    await assert.rejects(
      () => client.query(DOWN),
      /down 0052_fraud_settings_usd_thresholds abortado/,
    );
  });
});

dbTest("0052: down restaura la regla BOB y elimina solo las columnas nuevas", async () => {
  const pool = await testPool();
  await withTestTransaction(pool, async (client: PoolClient) => {
    await client.query(
      `UPDATE fraud_settings
       SET enabled = false,
           high_value_threshold_bob = 500,
           manual_review_threshold_bob = 2000
       WHERE id = true`,
    );
    await client.query(DOWN);
    const columns = await client.query<{ column_name: string }>(
      `SELECT column_name FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name = 'fraud_settings'
         AND column_name IN ('high_value_threshold_usd', 'manual_review_threshold_usd', 'high_value_threshold_bob')`,
    );
    const names = columns.rows.map((row) => row.column_name).sort();
    assert.deepEqual(names, ["high_value_threshold_bob"]);
    const constraint = await client.query<{ def: string }>(
      `SELECT pg_get_constraintdef(oid) AS def FROM pg_constraint
       WHERE conrelid = 'public.fraud_settings'::regclass
         AND conname = 'ck_fraud_enable_thresholds'`,
    );
    assert.match(constraint.rows[0]?.def ?? "", /high_value_threshold_bob/);
  });
});

/**
 * Migración `0050_binance_sapi_cobro_unico.sql` — nota (`note_code`) del pago
 * Binance, estado/rate guard de sincronización SAPI y TTL global de 15 min.
 */
import test, { after } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Pool } from "pg";
import { generateOpaqueToken } from "../../src/lib/tokens/opaque-token.ts";
import {
  ensureSchemaOnce,
  isHappyPathAvailable,
  openHarnessPool,
  resolveTestDatabaseUrl,
  withTestTransaction,
} from "../../scripts/pg-test-harness.mjs";

const root = process.cwd();
const migrationSql = readFileSync(
  join(root, "db/migrations/0050_binance_sapi_cobro_unico.sql"),
  "utf8",
);
const canonicalSchema = readFileSync(join(root, "db/schema.sql"), "utf8");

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

test("0050: el dump incluye note_code, tabla de sync, índice y la migración", () => {
  for (const token of [
    "note_code text",
    "ck_payments_note_code_format",
    "CREATE TABLE public.binance_sapi_sync_state",
    "CREATE INDEX ix_payments_binance_sapi_match",
    "trg_binance_sapi_sync_state_updated_at",
    "retry_after_until timestamp with time zone",
    "('0050')",
  ]) {
    assert.ok(canonicalSchema.includes(token), `falta en schema.sql: ${token}`);
  }
});

const dbTest = isHappyPathAvailable() ? test : test.skip;

dbTest("0050: migrate:up es idempotente y crea las invariantes", async () => {
  const pool = await testPool();
  const up = migrationSql.split("-- migrate:down")[0] ?? "";
  await withTestTransaction(pool, async (client) => {
    await client.query(up);
    const column = await client.query<{ data_type: string }>(
      `SELECT data_type FROM information_schema.columns
        WHERE table_schema='public' AND table_name='payments' AND column_name='note_code'`,
    );
    assert.equal(column.rows[0]?.data_type, "text");

    const state = await client.query<{ n: string }>(
      `SELECT count(*) AS n FROM binance_sapi_sync_state WHERE id = true`,
    );
    assert.equal(state.rows[0]?.n, "1");

    const ttl = await client.query<{ reservation_ttl_minutes: number }>(
      `SELECT reservation_ttl_minutes FROM store_settings WHERE id = true`,
    );
    assert.equal(ttl.rows[0]?.reservation_ttl_minutes, 15);
  });
});

dbTest("0050: note_code acepta solo 5 caracteres del alfabeto permitido", async () => {
  const pool = await testPool();
  await withTestTransaction(pool, async (client) => {
    const { hash } = generateOpaqueToken();
    const order = await client.query<{ id: string }>(
      `INSERT INTO orders (
         user_id, guest_email, buyer_type, access_token_hash, status,
         currency, subtotal, discount_total, total, expires_at, created_ip,
         price_audience, fx_rate_to_bob
       ) VALUES (
         NULL, 'guest@test.local', 'guest', $1, 'pending_payment',
         'USD', 10.00, 0, 10.00, now() + interval '15 minutes', NULL,
         'client', 6.960000
       ) RETURNING id`,
      [hash],
    );
    const insertSql = `INSERT INTO payments (
       order_id, method_code, status, currency, amount_expected, amount_bob,
       note_code, expires_at
     ) VALUES ($1, 'binance_pay', 'failed', 'USD', 10.00371, 69.63, $2, now() + interval '15 minutes')`;
    const insert = (code: string) => client.query(insertSql, [order.rows[0]!.id, code]);
    const rejectCode = async (code: string) => {
      await client.query("SAVEPOINT sp_note_code");
      await assert.rejects(() => insert(code), /ck_payments_note_code_format/);
      await client.query("ROLLBACK TO SAVEPOINT sp_note_code");
    };

    await insert("PX7K2");
    await insert("ABCDH");
    await rejectCode("PX7K2 ");
    await rejectCode("px7k2");
    await rejectCode("PX7K");
    await rejectCode("PQ0RS");
  });
});

dbTest("0050: binance_sapi_sync_state es fila única y valida la ventana", async () => {
  const pool = await testPool();
  await withTestTransaction(pool, async (client) => {
    await client.query("SAVEPOINT sp_id");
    await assert.rejects(
      () => client.query(`INSERT INTO binance_sapi_sync_state (id) VALUES (false)`),
      /binance_sapi_sync_state_id_check|check constraint/i,
    );
    await client.query("ROLLBACK TO SAVEPOINT sp_id");
    await client.query("SAVEPOINT sp_window");
    await assert.rejects(
      () => client.query(`UPDATE binance_sapi_sync_state SET calls_in_window = 1, window_started_at = NULL`),
      /ck_binance_sapi_sync_window/,
    );
    await client.query("ROLLBACK TO SAVEPOINT sp_window");
  });
});

dbTest("0050: el down se niega si hay pagos con note_code", async () => {
  const pool = await testPool();
  const down = migrationSql.split("-- migrate:down")[1] ?? "";
  await withTestTransaction(pool, async (client) => {
    const { hash } = generateOpaqueToken();
    const order = await client.query<{ id: string }>(
      `INSERT INTO orders (
         user_id, guest_email, buyer_type, access_token_hash, status,
         currency, subtotal, discount_total, total, expires_at, created_ip,
         price_audience, fx_rate_to_bob
       ) VALUES (
         NULL, 'guest@test.local', 'guest', $1, 'pending_payment',
         'USD', 10.00, 0, 10.00, now() + interval '15 minutes', NULL,
         'client', 6.960000
       ) RETURNING id`,
      [hash],
    );
    await client.query(
      `INSERT INTO payments (
         order_id, method_code, status, currency, amount_expected, amount_bob,
         note_code, expires_at
       ) VALUES ($1, 'binance_pay', 'created', 'USD', 10.00371, 69.63, 'PX7K2', now() + interval '15 minutes')`,
      [order.rows[0]!.id],
    );
    await assert.rejects(() => client.query(down), /down 0050_binance_sapi_cobro_unico abortado/);
  });
});

dbTest("0050: el down revierte esquema cuando no hay pagos con note_code", async () => {
  const pool = await testPool();
  const down = migrationSql.split("-- migrate:down")[1] ?? "";
  await withTestTransaction(pool, async (client) => {
    await client.query(down);
    const column = await client.query(
      `SELECT 1 FROM information_schema.columns
        WHERE table_schema='public' AND table_name='payments' AND column_name='note_code'`,
    );
    assert.equal(column.rowCount, 0);
    const table = await client.query(
      `SELECT to_regclass('public.binance_sapi_sync_state') AS table_name`,
    );
    assert.equal(table.rows[0]?.table_name, null);
    const index = await client.query(
      `SELECT to_regclass('public.ix_payments_binance_sapi_match') AS index_name`,
    );
    assert.equal(index.rows[0]?.index_name, null);
  });
});

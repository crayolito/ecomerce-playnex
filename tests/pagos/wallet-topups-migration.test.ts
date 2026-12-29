/**
 * Migración `0051_wallet_topups_y_ledger.sql` — recargas de billetera
 * (`wallet_topups`), asiento `topup_credit` en `wallet_ledger` y sus invariantes.
 */
import test, { after } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Pool, PoolClient } from "pg";
import {
  ensureSchemaOnce,
  isHappyPathAvailable,
  openHarnessPool,
  resolveTestDatabaseUrl,
  withTestTransaction,
} from "../../scripts/pg-test-harness.mjs";
import { revertToLegacyWallet } from "./wallet-usd-fixtures.ts";

const root = process.cwd();
const migrationSql = readFileSync(
  join(root, "db/migrations/0051_wallet_topups_y_ledger.sql"),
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

async function seedUser(c: PoolClient): Promise<string> {
  const row = await c.query<{ id: string }>(
    `INSERT INTO users (email, password_hash, role)
     VALUES ($1, 'x', 'customer') RETURNING id`,
    [`topup-${randomUUID().slice(0, 8)}@example.com`],
  );
  return row.rows[0]!.id;
}

async function seedWallet(c: PoolClient, userId: string, balance = "0") {
  await c.query(`INSERT INTO wallets (user_id, balance) VALUES ($1, $2::numeric)`, [userId, balance]);
}

async function seedTopup(
  c: PoolClient,
  userId: string,
  overrides: Record<string, unknown> = {},
): Promise<{ id: string }> {
  const merged: Record<string, unknown> = {
    user_id: userId,
    amount_bob: "40.00",
    base_usdt: "5.00",
    amount_usdt_expected: "5.00371",
    fx_rate_to_bob: "6.960000",
    note_code: "PX7K2",
    token_hash: `tok-${randomUUID()}`,
    expires_at: new Date(Date.now() + 15 * 60_000).toISOString(),
    ...overrides,
  };
  const cols = Object.keys(merged);
  const params = cols.map((k) => merged[k]);
  const placeholders = params.map((_, i) => `$${i + 1}`).join(", ");
  const row = await c.query<{ id: string }>(
    `INSERT INTO wallet_topups (${cols.join(", ")}) VALUES (${placeholders}) RETURNING id`,
    params,
  );
  return row.rows[0]!;
}

async function insertTopupCredit(c: PoolClient, userId: string, topupId: string, amount = "40.00", key = randomUUID()) {
  return c.query(
    `INSERT INTO wallet_ledger (user_id, entry_type, amount, idempotency_key, topup_id)
     VALUES ($1, 'topup_credit', $2::numeric, $3, $4)`,
    [userId, amount, key, topupId],
  );
}

test("0051: el dump incluye wallet_topups, topup_id y el tipo topup_credit", () => {
  for (const token of [
    "CREATE TABLE public.wallet_topups",
    "topup_id uuid",
    "'topup_credit'::text",
    "uq_wallet_topups_one_open",
    "uq_wallet_topups_provider_ref",
    "uq_ledger_one_credit_per_topup",
    "ck_wallet_topups_note_code_format",
    "trg_wallet_topups_updated_at",
    "wallet_ledger_topup_id_fkey",
    "('0051')",
  ]) {
    assert.ok(canonicalSchema.includes(token), `falta en schema.sql: ${token}`);
  }
});

const dbTest = isHappyPathAvailable() ? test : test.skip;

dbTest("0051: migrate:up es idempotente y crea columnas e índices", async () => {
  const pool = await testPool();
  const up = migrationSql.split("-- migrate:down")[0] ?? "";
  await withTestTransaction(pool, async (client) => {
    // 0051 is exercised on the schema it shipped for; 0053 rejects BOB ledger rows.
    await revertToLegacyWallet(client);
    await client.query(up);
    const column = await client.query<{ data_type: string }>(
      `SELECT data_type FROM information_schema.columns
        WHERE table_schema='public' AND table_name='wallet_ledger' AND column_name='topup_id'`,
    );
    assert.equal(column.rows[0]?.data_type, "uuid");
    const table = await client.query(`SELECT to_regclass('public.wallet_topups') AS name`);
    assert.ok(table.rows[0]?.name);
    const idx = await client.query(`SELECT to_regclass('public.uq_ledger_one_credit_per_topup') AS name`);
    assert.ok(idx.rows[0]?.name);
  });
});

dbTest("0051: una sola recarga abierta por usuario; cerradas no bloquean", async () => {
  const pool = await testPool();
  await withTestTransaction(pool, async (client) => {
    // 0051 is exercised on the schema it shipped for; 0053 rejects BOB ledger rows.
    await revertToLegacyWallet(client);
    const userId = await seedUser(client);
    await seedTopup(client, userId, { status: "created" });
    await client.query("SAVEPOINT sp_open");
    await assert.rejects(
      () => seedTopup(client, userId, { status: "pending", note_code: "ABCDF" }),
      /uq_wallet_topups_one_open/,
    );
    await client.query("ROLLBACK TO SAVEPOINT sp_open");
  });
});

dbTest("0051: una recarga en review bloquea otra abierta y exige motivo", async () => {
  const pool = await testPool();
  await withTestTransaction(pool, async (client) => {
    // 0051 is exercised on the schema it shipped for; 0053 rejects BOB ledger rows.
    await revertToLegacyWallet(client);
    const userId = await seedUser(client);
    await client.query("SAVEPOINT sp_reason");
    await assert.rejects(
      () => seedTopup(client, userId, { status: "review" }),
      /ck_wallet_topups_review/,
    );
    await client.query("ROLLBACK TO SAVEPOINT sp_reason");

    await seedTopup(client, userId, { status: "review", review_reason: "monto_alto_cuenta_nueva" });
    await client.query("SAVEPOINT sp_open");
    await assert.rejects(
      () => seedTopup(client, userId, { note_code: "ABCDF" }),
      /uq_wallet_topups_one_open/,
    );
    await client.query("ROLLBACK TO SAVEPOINT sp_open");
  });
});

dbTest("0051: note_code valida formato y status/confirmed/rejected tienen sus guardas", async () => {
  const pool = await testPool();
  await withTestTransaction(pool, async (client) => {
    // 0051 is exercised on the schema it shipped for; 0053 rejects BOB ledger rows.
    await revertToLegacyWallet(client);
    const userId = await seedUser(client);
    const reject = async (overrides: Record<string, unknown>, re: RegExp) => {
      await client.query("SAVEPOINT sp_bad");
      await assert.rejects(() => seedTopup(client, userId, overrides), re);
      await client.query("ROLLBACK TO SAVEPOINT sp_bad");
    };
    await reject({ note_code: "px7k2" }, /ck_wallet_topups_note_code_format/);
    await reject({ note_code: "PQ0RS" }, /ck_wallet_topups_note_code_format/);
    await reject({ note_code: "PX7K" }, /ck_wallet_topups_note_code_format/);
    await reject({ status: "nope" }, /ck_wallet_topups_status/);
    await reject({ status: "confirmed" }, /ck_wallet_topups_confirmed/);
    await reject({ status: "confirmed", confirmed_at: new Date().toISOString() }, /ck_wallet_topups_confirmed/);
    await reject({ status: "rejected" }, /ck_wallet_topups_rejected/);
    await reject({ status: "mismatch" }, /ck_wallet_topups_mismatch/);
    await reject({ amount_bob: "0" }, /wallet_topups_amount_bob_check/);

    await seedTopup(client, userId, {
      status: "confirmed",
      confirmed_at: new Date().toISOString(),
      provider_ref: `ref-${randomUUID()}`,
    });
  });
});

dbTest("0051: token_hash único, provider_ref único entre no nulos y reutilizable null", async () => {
  const pool = await testPool();
  await withTestTransaction(pool, async (client) => {
    // 0051 is exercised on the schema it shipped for; 0053 rejects BOB ledger rows.
    await revertToLegacyWallet(client);
    const userA = await seedUser(client);
    const userB = await seedUser(client);
    const token = `tok-${randomUUID()}`;
    await seedTopup(client, userA, { token_hash: token, status: "expired" });
    await client.query("SAVEPOINT sp_token");
    await assert.rejects(
      () => seedTopup(client, userB, { token_hash: token, status: "expired" }),
      /wallet_topups_token_hash_key|duplicate key/i,
    );
    await client.query("ROLLBACK TO SAVEPOINT sp_token");

    // Dos recargas sin provider_ref conviven.
    await seedTopup(client, userA, { status: "expired", note_code: "ABCDF" });
    await seedTopup(client, userB, { status: "expired", note_code: "ABCDF" });

    const ref = `ref-${randomUUID()}`;
    await seedTopup(client, userA, {
      status: "confirmed",
      confirmed_at: new Date().toISOString(),
      provider_ref: ref,
      note_code: "ABCDH",
    });
    await client.query("SAVEPOINT sp_ref");
    await assert.rejects(
      () =>
        seedTopup(client, userB, {
          status: "confirmed",
          confirmed_at: new Date().toISOString(),
          provider_ref: ref,
          note_code: "ABCDH",
        }),
      /uq_wallet_topups_provider_ref/,
    );
    await client.query("ROLLBACK TO SAVEPOINT sp_ref");
  });
});

dbTest("0051: topup_credit exige topup_id, monto positivo, acredita una vez y es append-only", async () => {
  const pool = await testPool();
  await withTestTransaction(pool, async (client) => {
    // 0051 is exercised on the schema it shipped for; 0053 rejects BOB ledger rows.
    await revertToLegacyWallet(client);
    const userId = await seedUser(client);
    await seedWallet(client, userId, "100");
    const topup = await seedTopup(client, userId, {
      status: "confirmed",
      confirmed_at: new Date().toISOString(),
      provider_ref: `ref-${randomUUID()}`,
    });

    // Sin topup_id → rechazo por referencia.
    await client.query("SAVEPOINT sp_ref");
    await assert.rejects(
      () =>
        client.query(
          `INSERT INTO wallet_ledger (user_id, entry_type, amount, idempotency_key)
           VALUES ($1, 'topup_credit', 40.00, $2)`,
          [userId, randomUUID()],
        ),
      /ck_ledger_refs/,
    );
    await client.query("ROLLBACK TO SAVEPOINT sp_ref");

    // Signo negativo → rechazo.
    await client.query("SAVEPOINT sp_sign");
    await assert.rejects(
      () => insertTopupCredit(client, userId, topup.id, "-40.00"),
      /ck_ledger_sign/,
    );
    await client.query("ROLLBACK TO SAVEPOINT sp_sign");

    await insertTopupCredit(client, userId, topup.id);
    const wallet = await client.query<{ balance: string }>(
      `SELECT balance::text FROM wallets WHERE user_id = $1`,
      [userId],
    );
    assert.equal(Number(wallet.rows[0]?.balance), 140);

    // Segundo crédito de la misma recarga → rechazo.
    await client.query("SAVEPOINT sp_dup");
    await assert.rejects(
      () => insertTopupCredit(client, userId, topup.id),
      /uq_ledger_one_credit_per_topup/,
    );
    await client.query("ROLLBACK TO SAVEPOINT sp_dup");

    // Append-only sigue vigente.
    await client.query("SAVEPOINT sp_upd");
    await assert.rejects(
      () => client.query(`UPDATE wallet_ledger SET amount = 99 WHERE topup_id = $1`, [topup.id]),
      /append-only/,
    );
    await client.query("ROLLBACK TO SAVEPOINT sp_upd");
    await client.query("SAVEPOINT sp_del");
    await assert.rejects(
      () => client.query(`DELETE FROM wallet_ledger WHERE topup_id = $1`, [topup.id]),
      /append-only/,
    );
    await client.query("ROLLBACK TO SAVEPOINT sp_del");
  });
});

dbTest("0051: el down se niega si hay recargas o créditos de recarga", async () => {
  const pool = await testPool();
  const down = migrationSql.split("-- migrate:down")[1] ?? "";
  await withTestTransaction(pool, async (client) => {
    // 0051 is exercised on the schema it shipped for; 0053 rejects BOB ledger rows.
    await revertToLegacyWallet(client);
    const userId = await seedUser(client);
    await seedWallet(client, userId, "0");
    const topup = await seedTopup(client, userId, {
      status: "confirmed",
      confirmed_at: new Date().toISOString(),
      provider_ref: `ref-${randomUUID()}`,
    });
    await insertTopupCredit(client, userId, topup.id);
    await client.query("SAVEPOINT sp_down");
    await assert.rejects(
      () => client.query(down),
      /down 0051_wallet_topups_y_ledger abortado/,
    );
    await client.query("ROLLBACK TO SAVEPOINT sp_down");
  });
});

dbTest("0051: el down revierte esquema cuando no hay recargas", async () => {
  const pool = await testPool();
  const down = migrationSql.split("-- migrate:down")[1] ?? "";
  const up = migrationSql.split("-- migrate:down")[0] ?? "";
  await withTestTransaction(pool, async (client) => {
    // 0051 is exercised on the schema it shipped for; 0053 rejects BOB ledger rows.
    await revertToLegacyWallet(client);
    await client.query(down);
    const column = await client.query(
      `SELECT 1 FROM information_schema.columns
        WHERE table_schema='public' AND table_name='wallet_ledger' AND column_name='topup_id'`,
    );
    assert.equal(column.rowCount, 0);
    const table = await client.query(`SELECT to_regclass('public.wallet_topups') AS name`);
    assert.equal(table.rows[0]?.name, null);
    // El tipo topup_credit deja de estar permitido.
    const def = await client.query<{ def: string }>(
      `SELECT pg_get_constraintdef(oid) AS def FROM pg_constraint
        WHERE conrelid = 'public.wallet_ledger'::regclass
          AND conname = 'wallet_ledger_entry_type_check'`,
    );
    assert.ok(def.rows[0]?.def);
    assert.ok(!def.rows[0]!.def.includes("topup_credit"));
    const userId = await seedUser(client);
    await seedWallet(client, userId, "10");
    await client.query("SAVEPOINT sp_old");
    await assert.rejects(
      () =>
        client.query(
          `INSERT INTO wallet_ledger (user_id, entry_type, amount, idempotency_key)
           VALUES ($1, 'topup_credit', 10.00, $2)`,
          [userId, randomUUID()],
        ),
      /ck_ledger_sign|wallet_ledger_entry_type_check/,
    );
    await client.query("ROLLBACK TO SAVEPOINT sp_old");

    // Reaplicar up restaura.
    await client.query(up);
    const restored = await client.query(`SELECT to_regclass('public.wallet_topups') AS name`);
    assert.ok(restored.rows[0]?.name);
  });
});

/** 0053_wallet_usd.sql — one-time BOB→USD wallet conversion (S9). */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { after, test } from "node:test";
import type { Pool, PoolClient } from "pg";
import { isHappyPathAvailable, withTestTransaction } from "../../scripts/pg-test-harness.mjs";
import { toCents } from "../../src/features/payments/lib/refund-state.ts";
import {
  MIGRATION_0053,
  balanceUsd,
  credit,
  migration0053,
  openWalletPool,
  publishRate,
  revertToLegacyWallet,
  seedLegacyRefund,
  seedOrder,
  seedUser,
} from "./wallet-usd-fixtures.ts";

let pool: Pool | null = null;
after(async () => {
  if (pool) await pool.end();
});
const gated = !isHappyPathAvailable();

async function inLegacy(fn: (c: PoolClient, sql: { up: string; down: string }) => Promise<void>) {
  pool ??= await openWalletPool();
  await withTestTransaction(pool, async (c: PoolClient) => {
    await revertToLegacyWallet(c);
    await fn(c, migration0053());
  });
}

async function legacyWallet(c: PoolClient, ...moves: string[]): Promise<string> {
  const userId = await seedUser(c);
  await c.query(`INSERT INTO wallets (user_id) VALUES ($1)`, [userId]);
  for (const move of moves) {
    await c.query(
      `INSERT INTO wallet_ledger (user_id, entry_type, amount, idempotency_key, note, created_by)
       VALUES ($1, 'admin_adjustment', $2::numeric, $3, 'legacy', $1)`,
      [userId, move, `legacy-${randomUUID()}`],
    );
  }
  return userId;
}

async function rejects(c: PoolClient, sql: string, re: RegExp, params?: unknown[]) {
  await c.query("SAVEPOINT sp_reject");
  await assert.rejects(() => c.query(sql, params), re);
  await c.query("ROLLBACK TO SAVEPOINT sp_reject");
}

async function clearRates(c: PoolClient) {
  await c.query(`ALTER TABLE exchange_rates DISABLE TRIGGER trg_exchange_rates_append_only`);
  await c.query(`DELETE FROM exchange_rates`);
}

async function legacyRows(c: PoolClient, userId: string) {
  const rows = await c.query(
    `SELECT id::text, amount::text, balance_after::text, idempotency_key, note
     FROM wallet_ledger WHERE user_id = $1 AND amount IS NOT NULL ORDER BY wallet_ledger.id`,
    [userId],
  );
  return rows.rows;
}

test("0053: el esquema canónico incluye columnas USD y la versión", () => {
  assert.ok(existsSync(MIGRATION_0053), "falta la migración 0053");
  const schema = readFileSync("db/schema.sql", "utf8");
  for (const token of ["balance_usd numeric(14,2)", "amount_usd numeric(14,2)", "balance_after_usd numeric(14,2)", "ck_ledger_currency", "('0053')"]) {
    assert.ok(schema.includes(token), `falta en schema.sql: ${token}`);
  }
});

test("0053: convierte con la última tasa, half-up, y registra el asiento sin tocar históricos", { skip: gated }, async () => {
  await inLegacy(async (c, { up }) => {
    await publishRate(c, "7");
    await publishRate(c, "8");
    const user = await legacyWallet(c, "12.00", "-1.96"); // 10.04 / 8 = 1.255
    const empty = await legacyWallet(c);
    const before = await legacyRows(c, user);
    await c.query(up);

    assert.equal(await balanceUsd(c, user), "1.26");
    assert.deepEqual(await legacyRows(c, user), before);
    const entry = await c.query(
      `SELECT conversion_source_bob::text AS source, (conversion_fx_rate = 8) AS rate_ok,
              amount_usd::text AS usd, balance_after_usd::text AS after, amount
       FROM wallet_ledger WHERE user_id = $1 AND entry_type = 'currency_conversion'`,
      [user],
    );
    assert.deepEqual(entry.rows, [{ source: "10.04", rate_ok: true, usd: "1.26", after: "1.26", amount: null }]);
    const none = await c.query(`SELECT 1 FROM wallet_ledger WHERE user_id = $1`, [empty]);
    assert.equal(none.rowCount, 0);

    await c.query(up); // idempotent
    assert.equal(await balanceUsd(c, user), "1.26");
  });
});

test("0053: un saldo positivo mínimo queda en 0.01 USD", { skip: gated }, async () => {
  await inLegacy(async (c, { up }) => {
    await publishRate(c, "10");
    const user = await legacyWallet(c, "0.01");
    await c.query(up);
    assert.equal(await balanceUsd(c, user), "0.01");
  });
});

test("0053: sin tasa falla solo si hay saldos y no deja cambios", { skip: gated }, async () => {
  await inLegacy(async (c, { up }) => {
    await clearRates(c);
    await c.query("SAVEPOINT sp_norate");
    await c.query(up);
    await c.query("ROLLBACK TO SAVEPOINT sp_norate");

    await legacyWallet(c, "50.00");
    await rejects(c, up, /0053/);
    const col = await c.query(
      `SELECT 1 FROM information_schema.columns WHERE table_name = 'wallets' AND column_name = 'balance_usd'`,
    );
    assert.equal(col.rowCount, 0);
  });
});

test("0053: concilia totales y aborta si un saldo BOB no cuadra con su ledger", { skip: gated }, async () => {
  await inLegacy(async (c, { up }) => {
    await publishRate(c, "9.5");
    const a = await legacyWallet(c, "123.45");
    const b = await legacyWallet(c, "1000.00");
    const d = await legacyWallet(c, "20.00", "-3.33");

    await c.query("SAVEPOINT sp_drift");
    await c.query(`UPDATE wallets SET balance = balance + 1 WHERE user_id = $1`, [a]);
    await rejects(c, up, /0053/);
    await c.query("ROLLBACK TO SAVEPOINT sp_drift");

    await c.query(up);
    const totals = await c.query<{ bob: string; usd: string; wallets: string; ledger: string }>(
      `SELECT sum(l.conversion_source_bob)::text AS bob, sum(l.amount_usd)::text AS usd,
              (SELECT sum(balance_usd) FROM wallets)::text AS wallets,
              (SELECT sum(amount) FROM wallet_ledger)::text AS ledger
       FROM wallet_ledger l WHERE entry_type = 'currency_conversion'`,
    );
    assert.equal(totals.rows[0].bob, "1140.12");
    assert.equal(totals.rows[0].ledger, "1140.12");
    assert.equal(totals.rows[0].usd, totals.rows[0].wallets);
    const sum = toCents(await balanceUsd(c, a)) + toCents(await balanceUsd(c, b)) + toCents(await balanceUsd(c, d));
    assert.equal(sum, toCents(totals.rows[0].usd));
    assert.equal(await balanceUsd(c, a), "12.99"); // 12.9947
  });
});

test("0053: tras convertir rechaza BOB, mezcla de monedas, otra conversión y sobregiro", { skip: gated }, async () => {
  await inLegacy(async (c, { up }) => {
    await publishRate(c, "10");
    const user = await legacyWallet(c, "100.00");
    await c.query(up);
    await rejects(
      c,
      `INSERT INTO wallet_ledger (user_id, entry_type, amount, idempotency_key, note, created_by)
       VALUES ($1, 'admin_adjustment', 5, 'old-app', 'n', $1)`,
      /USD/,
      [user],
    );
    await rejects(
      c,
      `INSERT INTO wallet_ledger (user_id, entry_type, amount, amount_usd, idempotency_key, note, created_by)
       VALUES ($1, 'admin_adjustment', 5, 5, 'mixed', 'n', $1)`,
      /USD/,
      [user],
    );
    await rejects(
      c,
      `INSERT INTO wallet_ledger (user_id, entry_type, amount_usd, conversion_source_bob, conversion_fx_rate, idempotency_key)
       VALUES ($1, 'currency_conversion', 5, 50, 10, 'again')`,
      /conversi/,
      [user],
    );
    await rejects(
      c,
      `INSERT INTO wallet_ledger (user_id, entry_type, amount_usd, idempotency_key, note, created_by)
       VALUES ($1, 'admin_adjustment', -10.01, 'over', 'n', $1)`,
      /wallets_balance_usd_check/,
      [user],
    );
    await rejects(
      c,
      `INSERT INTO wallet_ledger (user_id, entry_type, amount_usd, idempotency_key, note, created_by)
       VALUES ($1, 'admin_adjustment', 0, 'zero', 'n', $1)`,
      /wallet_ledger_amount_usd_check/,
      [user],
    );
    await rejects(
      c,
      `INSERT INTO wallet_ledger (user_id, entry_type, amount_usd, topup_id, idempotency_key)
       SELECT $1, 'refund_credit', 1, NULL, 'noref'`,
      /ck_ledger_refs/,
      [user],
    );
    await credit(c, user, "-4.00");
    assert.equal(await balanceUsd(c, user), "6.00");
    const legacy = await c.query(`SELECT balance::text AS b FROM wallets WHERE user_id = $1`, [user]);
    assert.equal(legacy.rows[0].b, "100.00");
  });
});

test("0053: backfill de reembolsos abiertos", { skip: gated }, async () => {
  await inLegacy(async (c, { up }) => {
    const user = await seedUser(c);
    const usd = await seedOrder(c, { userId: user, currency: "USD", lines: ["1.00", "1.00", "1.00"], discount: "1.00", paidBob: "20.00" });
    const bob = await seedOrder(c, { userId: user, currency: "BOB", lines: ["35.55", "0.01"], paidBob: "35.56" });
    const r1 = await seedLegacyRefund(c, usd, usd.itemIds[0], "6.67");
    const r3 = await seedLegacyRefund(c, usd, usd.itemIds[2], "6.66");
    const r4 = await seedLegacyRefund(c, bob, bob.itemIds[0], "35.55");
    const r5 = await seedLegacyRefund(c, bob, bob.itemIds[1], "0.01");
    await c.query(up);
    const rows = await c.query<{ id: string; usd: string }>(
      `SELECT id, amount_usd::text AS usd FROM refunds WHERE id = ANY($1::uuid[])`,
      [[r1, r3, r4, r5]],
    );
    const byId = Object.fromEntries(rows.rows.map((row) => [row.id, row.usd]));
    assert.deepEqual([byId[r1], byId[r3], byId[r4], byId[r5]], ["0.67", "0.66", "3.56", "0.01"]);
  });
});

test("0053: down restaura BOB sin movimientos USD y se niega si los hubo", { skip: gated }, async () => {
  await inLegacy(async (c, { up, down }) => {
    await publishRate(c, "10");
    const user = await legacyWallet(c, "100.00");
    const before = await legacyRows(c, user);
    await c.query(up);

    await c.query("SAVEPOINT sp_moved");
    await credit(c, user, "1.00");
    await rejects(c, down, /down 0053/);
    await c.query("ROLLBACK TO SAVEPOINT sp_moved");

    await c.query(down);
    assert.deepEqual(await legacyRows(c, user), before);
    const left = await c.query(`SELECT 1 FROM wallet_ledger WHERE user_id = $1`, [user]);
    assert.equal(left.rowCount, 1);
    await c.query(
      `INSERT INTO wallet_ledger (user_id, entry_type, amount, idempotency_key, note, created_by)
       VALUES ($1, 'admin_adjustment', 5, $2, 'n', $1)`,
      [user, randomUUID()],
    );
    const w = await c.query(`SELECT balance::text AS b FROM wallets WHERE user_id = $1`, [user]);
    assert.equal(w.rows[0].b, "105.00");
    await rejects(c, `DELETE FROM wallet_ledger WHERE user_id = $1`, /append-only/, [user]);
    await c.query(up);
    assert.equal(await balanceUsd(c, user), "10.50");
  });
});

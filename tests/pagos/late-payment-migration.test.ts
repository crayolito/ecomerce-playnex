/**
 * Migración `0042_pagos_pago_tardio.sql` — constraints e índice, guardia down.
 *
 * Corre el SQL en un schema temporal dentro de la TX del test: así la guardia
 * down (que mira la BD entera) no choca con evidencia que otras pruebas de
 * concurrencia commitean en `public`, y el revert limpio se prueba de verdad.
 */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { after, test } from "node:test";
import type { Pool } from "pg";
import {
  ensureSchemaOnce,
  isHappyPathAvailable,
  openHarnessPool,
  resolveTestDatabaseUrl,
  withTestTransaction,
} from "../../scripts/pg-test-harness.mjs";

const root = process.cwd();
const migrationSql = readFileSync(
  join(root, "db/migrations/0042_pagos_pago_tardio.sql"),
  "utf8",
);
const available = isHappyPathAvailable();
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

test(
  "migración 0030: constraints de payments/casos y guardia down con evidencia",
  { skip: !available },
  async () => {
    const pool = await testPool();
    await withTestTransaction(pool, async (client) => {
      const schema = `late_mig_${randomUUID().replaceAll("-", "").slice(0, 12)}`;
      await client.query(`CREATE SCHEMA ${schema}`);
      await client.query(`SET LOCAL search_path = ${schema}, public`);

      await client.query(`
        CREATE TABLE orders (id uuid PRIMARY KEY DEFAULT uuidv7());
        CREATE TABLE payments (
          id uuid PRIMARY KEY DEFAULT uuidv7(),
          order_id uuid NOT NULL REFERENCES orders(id),
          status text NOT NULL,
          confirmed_at timestamptz,
          amount_received numeric(20,8),
          CONSTRAINT payments_status_check CHECK (status IN ('created','pending','confirmed','failed','expired','mismatch'))
        );
        CREATE TABLE audit_log (id bigserial PRIMARY KEY);
      `);

      const up = migrationSql.split("-- migrate:down")[0] ?? "";
      await client.query(up);

      const def = await client.query<{ def: string }>(
        `SELECT pg_get_constraintdef(oid) AS def FROM pg_constraint
          WHERE conname = 'payments_status_check'
            AND conrelid = 'payments'::regclass`,
      );
      assert.match(def.rows[0]?.def ?? "", /late_confirmed/);

      const idx = await client.query(
        `SELECT 1 FROM pg_indexes WHERE schemaname = $1 AND indexname = 'ix_payment_late_open'`,
        [schema],
      );
      assert.equal(idx.rowCount, 1);

      const lateDef = await client.query<{ def: string }>(
        `SELECT pg_get_constraintdef(oid) AS def FROM pg_constraint
          WHERE conname = 'ck_payment_late_confirmed'
            AND conrelid = 'payments'::regclass`,
      );
      assert.match(lateDef.rows[0]?.def ?? "", /late_confirmed/);

      const auditCol = await client.query(
        `SELECT 1 FROM information_schema.columns
          WHERE table_schema = $1 AND table_name = 'audit_log' AND column_name = 'correlation_id'`,
        [schema],
      );
      assert.equal(auditCol.rowCount, 1);

      const order = await client.query<{ id: string }>(
        `INSERT INTO orders (id) VALUES ($1) RETURNING id`,
        [randomUUID()],
      );
      // Sin confirmed_at/amount_received debe violar ck_payment_late_confirmed.
      await client.query("SAVEPOINT sp_invalid_late");
      await assert.rejects(
        () =>
          client.query(
            `INSERT INTO payments (order_id, status) VALUES ($1, 'late_confirmed')`,
            [order.rows[0]!.id],
          ),
        /ck_payment_late_confirmed/,
      );
      await client.query("ROLLBACK TO SAVEPOINT sp_invalid_late");

      const valid = await client.query<{ id: string }>(
        `INSERT INTO payments (order_id, status, confirmed_at, amount_received)
         VALUES ($1, 'late_confirmed', now(), 10) RETURNING id`,
        [order.rows[0]!.id],
      );
      await client.query(
        `INSERT INTO payment_late_confirmations (payment_id, order_id, reason, source, correlation_id)
         VALUES ($1, $2, 'order_expired', 'webhook', 'corr-1')`,
        [valid.rows[0]!.id, order.rows[0]!.id],
      );
      await client.query("SAVEPOINT sp_dup_late");
      await assert.rejects(
        () =>
          client.query(
            `INSERT INTO payment_late_confirmations (payment_id, order_id, reason, source, correlation_id)
             VALUES ($1, $2, 'order_expired', 'webhook', 'corr-2')`,
            [valid.rows[0]!.id, order.rows[0]!.id],
          ),
        /payment_late_confirmations_payment_id_key|duplicate key/,
      );
      await client.query("ROLLBACK TO SAVEPOINT sp_dup_late");

      // Reglas de consistencia del caso: descartado exige nota, nota ≤ 300.
      await client.query("SAVEPOINT sp_discard_note");
      await assert.rejects(
        () =>
          client.query(
            `UPDATE payment_late_confirmations
                SET status = 'resolved_discarded',
                    resolved_by = NULL,
                    resolved_at = now(),
                    resolution_note = NULL
              WHERE payment_id = $1`,
            [valid.rows[0]!.id],
          ),
        /ck_late_resolution_consistent|ck_late_discard_note/,
      );
      await client.query("ROLLBACK TO SAVEPOINT sp_discard_note");

      const down = migrationSql.split("-- migrate:down")[1] ?? "";
      await client.query("SAVEPOINT sp_down");
      await assert.rejects(
        () => client.query(down),
        /down 0042_pagos_pago_tardio abortado/,
      );
      await client.query("ROLLBACK TO SAVEPOINT sp_down");

      // El down sobre BD sin evidencia revierte limpio.
      await client.query(`DELETE FROM payment_late_confirmations`);
      await client.query(
        `UPDATE payments SET status = 'pending', confirmed_at = NULL, amount_received = NULL`,
      );
      await client.query(down);
      const afterDown = await client.query(
        `SELECT 1 FROM information_schema.tables
          WHERE table_schema = $1 AND table_name = 'payment_late_confirmations'`,
        [schema],
      );
      assert.equal(afterDown.rowCount, 0);
      const auditAfter = await client.query(
        `SELECT 1 FROM information_schema.columns
          WHERE table_schema = $1 AND table_name = 'audit_log' AND column_name = 'correlation_id'`,
        [schema],
      );
      assert.equal(auditAfter.rowCount, 0);
      const statusAfter = await client.query<{ def: string }>(
        `SELECT pg_get_constraintdef(oid) AS def FROM pg_constraint
          WHERE conname = 'payments_status_check'
            AND conrelid = 'payments'::regclass`,
      );
      assert.doesNotMatch(statusAfter.rows[0]?.def ?? "", /late_confirmed/);
    });
  },
);

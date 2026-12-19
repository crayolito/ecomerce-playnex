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
} from "../../../scripts/pg-test-harness.mjs";

const root = process.cwd();
const migrationSql = readFileSync(
  join(root, "db/migrations/0035_hardening_observabilidad.sql"),
  "utf8",
);
const upSql = migrationSql.split("-- migrate:down")[0] ?? "";
const downSql = migrationSql.split("-- migrate:down")[1] ?? "";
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
  "0035: up idempotente, índice parcial y down con guardias de evidencia/0042",
  { skip: !available },
  async () => {
    const pool = await testPool();
    await withTestTransaction(pool, async (client) => {
      const schema = `obs_mig_${randomUUID().replaceAll("-", "").slice(0, 12)}`;
      await client.query(`CREATE SCHEMA ${schema}`);
      await client.query(`SET LOCAL search_path = ${schema}, public`);
      await client.query(`
        CREATE TABLE audit_log (
          id bigserial PRIMARY KEY,
          actor_type text NOT NULL,
          action text NOT NULL,
          entity_type text NOT NULL,
          correlation_id text
        );
        CREATE TABLE schema_migrations (version varchar PRIMARY KEY);
      `);
      // La columna se modela ausente para probar el ALTER real de la migración.
      await client.query("ALTER TABLE audit_log DROP COLUMN correlation_id");

      await client.query(upSql);
      await client.query(upSql);

      const col = await client.query(
        `SELECT 1 FROM information_schema.columns
          WHERE table_schema = $1 AND table_name = 'audit_log' AND column_name = 'correlation_id'`,
        [schema],
      );
      assert.equal(col.rowCount, 1);
      const idx = await client.query<{ indexdef: string }>(
        `SELECT indexdef FROM pg_indexes WHERE schemaname = $1 AND indexname = 'ix_audit_correlation'`,
        [schema],
      );
      assert.equal(idx.rowCount, 1);
      assert.match(idx.rows[0]!.indexdef, /WHERE \(correlation_id IS NOT NULL\)/);

      // down con 0042 (pago tardío) aplicada: dropea el índice, pero preserva la columna.
      await client.query("SAVEPOINT sp_0042");
      await client.query(`INSERT INTO schema_migrations (version) VALUES ('0042')`);
      await client.query(downSql);
      const colWith0042 = await client.query(
        `SELECT 1 FROM information_schema.columns
          WHERE table_schema = $1 AND table_name = 'audit_log' AND column_name = 'correlation_id'`,
        [schema],
      );
      assert.equal(colWith0042.rowCount, 1);
      const idxDropped = await client.query(
        `SELECT 1 FROM pg_indexes WHERE schemaname = $1 AND indexname = 'ix_audit_correlation'`,
        [schema],
      );
      assert.equal(idxDropped.rowCount, 0);
      await client.query("ROLLBACK TO SAVEPOINT sp_0042");

      // down sin 0042 con fila correlacionada: aborta y preserva evidencia/columna.
      await client.query(
        `INSERT INTO audit_log (actor_type, action, entity_type, correlation_id)
         VALUES ('system', 'test', 'order', 'corr-1')`,
      );
      await client.query("SAVEPOINT sp_evidence");
      await assert.rejects(
        () => client.query(downSql),
        /down 0035_hardening_observabilidad abortado/,
      );
      await client.query("ROLLBACK TO SAVEPOINT sp_evidence");
      const preserved = await client.query<{ correlation_id: string | null }>(
        "SELECT correlation_id FROM audit_log",
      );
      assert.equal(preserved.rows.length, 1);
      assert.equal(preserved.rows[0]!.correlation_id, "corr-1");
      const colAfterAbort = await client.query(
        `SELECT 1 FROM information_schema.columns
          WHERE table_schema = $1 AND table_name = 'audit_log' AND column_name = 'correlation_id'`,
        [schema],
      );
      assert.equal(colAfterAbort.rowCount, 1);

      // down limpio: sin 0042 y sin filas correlacionadas dropea columna e índice.
      await client.query("DELETE FROM audit_log");
      await client.query(downSql);
      const colAfter = await client.query(
        `SELECT 1 FROM information_schema.columns
          WHERE table_schema = $1 AND table_name = 'audit_log' AND column_name = 'correlation_id'`,
        [schema],
      );
      assert.equal(colAfter.rowCount, 0);
      const idxAfter = await client.query(
        `SELECT 1 FROM pg_indexes WHERE schemaname = $1 AND indexname = 'ix_audit_correlation'`,
        [schema],
      );
      assert.equal(idxAfter.rowCount, 0);
      // 0042 pudo revertirse antes y soltar la columna: repetir el down no falla (42703).
      await client.query(downSql);
    });
  },
);

/**
 * S5 — índices de la auditoría de BD (migración 0061). Verifica que existan
 * los índices que cubren las consultas calientes del admin, proveedores y pagos.
 */
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import type { Pool } from "pg";
import {
  ensureSchemaOnce,
  isHappyPathAvailable,
  openHarnessPool,
  resolveTestDatabaseUrl,
} from "../../scripts/pg-test-harness.mjs";

const hasDb = isHappyPathAvailable();
let pool: Pool | null = null;

const EXPECTED_INDEXES = [
  "ix_orders_created_id",
  "ix_orders_status_created_id",
  "ix_orders_paid_effective_time",
  "ix_payments_confirmed_method_time",
  "ix_payments_open_method_time",
  "ix_provider_orders_provider_created",
  "ix_provider_orders_failures",
  "ix_provider_orders_failures_time",
  "ix_provider_orders_provider_item_created",
  "ix_provider_sync_runs_ok_finished",
  "ix_provider_sync_runs_running",
  "ix_provider_sync_runs_failed_started",
  "ix_provider_requests_provider_time",
  "ix_refunds_item_created",
  "ix_refunds_pending_queue",
  "ix_wallet_topups_review_queue",
  "ix_jobs_dedup_key",
  "ix_webhook_events_purgeable",
  "ix_auth_attempt_failures_failed_at",
];

before(async () => {
  if (!hasDb) return;
  const url = resolveTestDatabaseUrl();
  assert.ok(url);
  ensureSchemaOnce(url);
  pool = await openHarnessPool(url);
});

after(async () => {
  if (pool) await pool.end();
});

test("S5: la migración 0061 crea los índices de consultas calientes", { skip: !hasDb }, async () => {
  assert.ok(pool);
  const result = await pool.query<{ indexname: string }>(
    `SELECT indexname
       FROM pg_indexes
      WHERE schemaname = 'public'
        AND indexname = ANY($1::text[])`,
    [EXPECTED_INDEXES],
  );
  const found = new Set(result.rows.map((row) => row.indexname));
  const missing = EXPECTED_INDEXES.filter((name) => !found.has(name));
  assert.deepEqual(missing, [], `faltan índices de la auditoría: ${missing.join(", ")}`);
});

test("S5: el índice de estado de pedidos conserva (status, created_at DESC) y suma id", { skip: !hasDb }, async () => {
  assert.ok(pool);
  const result = await pool.query<{ indexdef: string }>(
    `SELECT indexdef FROM pg_indexes
      WHERE schemaname = 'public' AND indexname = 'ix_orders_status_created_id'`,
  );
  const def = result.rows[0]?.indexdef ?? "";
  assert.match(def, /\(status, created_at DESC, id DESC\)/);
  const old = await pool.query(
    `SELECT 1 FROM pg_indexes
      WHERE schemaname = 'public' AND indexname = 'ix_orders_status_time'`,
  );
  assert.equal(old.rows.length, 0, "el índice viejo sin id fue reemplazado");
});

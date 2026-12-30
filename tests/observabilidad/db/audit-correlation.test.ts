import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, test } from "node:test";
import type { Pool } from "pg";
import { z } from "zod";
import {
  ensureSchemaOnce,
  isHappyPathAvailable,
  openHarnessPool,
  resolveTestDatabaseUrl,
  withTestTransaction,
} from "../../../scripts/pg-test-harness.mjs";
import { insertAudit } from "../../../src/lib/audit/insert-audit.ts";
import { resolveRequestIdsFromHeaders } from "../../../src/lib/errors/correlation.ts";
import { runAdminMutation } from "../../../src/features/admin/data/admin-mutation.ts";
import { insertProviderAudit } from "../../../src/features/vemper/data/audit.ts";
import { runFulfillmentTick } from "../../../src/features/entrega/infra/tick.ts";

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
  "AC-OBS-18: insertAudit persiste correlationId (trim/empty→NULL) y conserva append-only",
  { skip: !available },
  async () => {
    const pool = await testPool();
    await withTestTransaction(pool, async (client) => {
      const entityId = `audit-corr-${randomUUID()}`;
      const correlationId = `corr-${randomUUID()}`;

      await insertAudit(client, {
        actorType: "system",
        actorUserId: null,
        action: "test.audit.corr",
        entityType: "test",
        entityId,
        after: { ok: true },
        correlationId: `  ${correlationId}  `,
      });
      await insertAudit(client, {
        actorType: "system",
        actorUserId: null,
        action: "test.audit.corr",
        entityType: "test",
        entityId: `${entityId}-empty`,
        correlationId: "   ",
      });
      await insertAudit(client, {
        actorType: "system",
        actorUserId: null,
        action: "test.audit.corr",
        entityType: "test",
        entityId: `${entityId}-none`,
      });

      const rows = await client.query<{ entity_id: string; correlation_id: string | null }>(
        `SELECT entity_id, correlation_id FROM audit_log
          WHERE action = 'test.audit.corr' AND entity_id LIKE $1
          ORDER BY id ASC`,
        [`${entityId}%`],
      );
      assert.equal(rows.rows.length, 3);
      assert.equal(rows.rows[0]!.correlation_id, correlationId);
      assert.equal(rows.rows[1]!.correlation_id, null);
      assert.equal(rows.rows[2]!.correlation_id, null);

      await client.query("SAVEPOINT sp_append_only");
      await assert.rejects(
        () =>
          client.query(
            "UPDATE audit_log SET correlation_id = $1 WHERE entity_id = $2",
            ["tampered", entityId],
          ),
        /append-only/,
      );
      await client.query("ROLLBACK TO SAVEPOINT sp_append_only");

      const first = await client.query<{ correlation_id: string | null }>(
        "SELECT correlation_id FROM audit_log WHERE entity_id = $1",
        [entityId],
      );
      assert.equal(first.rows[0]!.correlation_id, correlationId);
    });
  },
);

test(
  "AC-OBS-18: escritor directo de proveedor persiste correlation_id o NULL",
  { skip: !available },
  async () => {
    const pool = await testPool();
    await withTestTransaction(pool, async (client) => {
      const entityId = `provider-audit-${randomUUID()}`;
      const correlationId = `corr-${randomUUID()}`;
      await insertProviderAudit(client, {
        action: "provider.products.auto_imported",
        entityType: "provider",
        entityId,
        after: { variants: 1 },
        correlationId,
      });
      await insertProviderAudit(client, {
        action: "provider.products.auto_imported",
        entityType: "provider",
        entityId: `${entityId}-null`,
        after: { variants: 0 },
      });

      const rows = await client.query<{ entity_id: string; correlation_id: string | null }>(
        `SELECT entity_id, correlation_id FROM audit_log
          WHERE action = 'provider.products.auto_imported' AND entity_id LIKE $1
          ORDER BY id ASC`,
        [`${entityId}%`],
      );
      assert.equal(rows.rows.length, 2);
      assert.equal(rows.rows[0]!.correlation_id, correlationId);
      assert.equal(rows.rows[1]!.correlation_id, null);
    });
  },
);

test(
  "AC-OBS-19: acción admin con header HTTP conocido persiste el correlationId en audit_log",
  { skip: !available },
  async () => {
    const pool = await testPool();
    const headerCorrelationId = `http-corr-${randomUUID()}`;
    const action = `test.obs.admin.${randomUUID()}`;
    const entityId = randomUUID();
    const adminId = randomUUID();
    const email = `obs-admin-${randomUUID()}@example.test`;

    const inserted = await pool.query<{ id: string }>(
      `INSERT INTO users (id, email, role, status, email_verified_at)
       VALUES ($1, $2, 'admin', 'active', now())
       RETURNING id`,
      [adminId, email],
    );
    assert.equal(inserted.rowCount, 1);

    const request = new Request("https://example.test/admin", {
      headers: { "x-correlation-id": headerCorrelationId },
    });
    const ids = resolveRequestIdsFromHeaders((name) => request.headers.get(name));
    assert.equal(ids.correlationId, headerCorrelationId);

    const result = await runAdminMutation(
      {
        getSession: async () => ({ userId: adminId, role: "admin" }),
        getIp: async () => "127.0.0.1",
        getCorrelationId: async () => ids.correlationId,
        pool,
        invalidate: () => undefined,
      },
      {},
      {
        action,
        entityType: "test",
        invalidate: null,
        schema: z.object({}),
        mutate: async () => ({
          entityId,
          before: null,
          after: { ok: true },
          data: { ok: true },
        }),
      },
    );
    assert.equal(result.ok, true);

    const audit = await pool.query<{ correlation_id: string | null }>(
      "SELECT correlation_id FROM audit_log WHERE action = $1 AND entity_id = $2",
      [action, entityId],
    );
    assert.equal(audit.rows.length, 1);
    assert.equal(audit.rows[0]!.correlation_id, headerCorrelationId);
  },
);

test(
  "AC-OBS-19: tick de Entrega usa el correlationId de la corrida en su audit",
  { skip: !available },
  async () => {
    const pool = await testPool();
    const correlationId = `tick-corr-${randomUUID()}`;
    const workerId = `obs-tick-${randomUUID()}`;

    const job = await pool.query<{ id: string }>(
      `INSERT INTO jobs (queue, type, payload, status, run_at, max_attempts)
       VALUES ('fulfillment', 'order.release', '{}'::jsonb, 'pending', '1970-01-01T00:00:00Z', 1)
       RETURNING id`,
    );
    const jobId = job.rows[0]!.id;
    try {
      const result = await runFulfillmentTick({
        db: pool,
        workerId,
        limit: 1,
        correlationId,
      });
      assert.equal(result.locked, true);
      assert.equal(result.correlationId, correlationId);
      assert.ok(result.dead >= 1);

      const audit = await pool.query<{ correlation_id: string | null }>(
        `SELECT correlation_id FROM audit_log
          WHERE action = 'delivery.release.dead'
            AND entity_id = $1
            AND after->>'correlationId' = $2`,
        [jobId, correlationId],
      );
      assert.equal(audit.rows.length, 1);
      assert.equal(audit.rows[0]!.correlation_id, correlationId);
    } finally {
      await pool.query("DELETE FROM jobs WHERE id = $1", [jobId]);
    }
  },
);

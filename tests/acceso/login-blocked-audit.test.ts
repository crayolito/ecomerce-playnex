import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import type { Pool } from "pg";
import {
  ensureSchemaOnce,
  isHappyPathAvailable,
  openHarnessPool,
  resolveTestDatabaseUrl,
  withTestTransaction,
} from "../../scripts/pg-test-harness.mjs";
import { login } from "../../src/lib/auth/login.ts";
import { INVALID_CREDENTIALS } from "../../src/lib/errors/codes.ts";
import { resetRateLimit } from "../../src/lib/rate-limit/memory-rate-limit.ts";

const gated = isHappyPathAvailable() ? false : "DB de test no disponible";

test("AC-ACC-03 durable: audit_log tiene una fila auth.login_blocked sin PII", { skip: gated }, async () => {
  const url = resolveTestDatabaseUrl();
  assert.ok(url);
  ensureSchemaOnce(url);
  const pool = await openHarnessPool(url);
  try {
    await withTestTransaction(pool, async (client) => {
      resetRateLimit();
      const email = `bloqueado-${randomUUID()}@test.local`;
      const inserted = await client.query<{ id: string }>(
        `INSERT INTO users (email, password_hash, role, status)
         VALUES ($1, 'hash-real-no-expuesto', 'customer', 'suspended')
         RETURNING id`,
        [email],
      );
      const userId = inserted.rows[0].id;
      const ip = "10.0.0.55";

      const verifyCalls: Array<{ plain: string; hash: string }> = [];
      const dbAsPool = {
        query: (sql: string, params?: unknown[]) => client.query(sql, params),
        connect: async () => client,
      } as unknown as Pool;

      const result = await login(
        { email, password: "intento", ip },
        {
          pool: dbAsPool,
          verifyPasswordFn: async (plain, hash) => {
            verifyCalls.push({ plain, hash });
            return false;
          },
        },
      );
      assert.equal(result.ok, false);
      if (!result.ok) assert.equal(result.error.code, INVALID_CREDENTIALS);
      assert.equal(verifyCalls.length, 1);

      const rows = await client.query<{
        action: string;
        actor_type: string;
        actor_user_id: string;
        entity_type: string;
        entity_id: string;
        ip: string;
        before: unknown;
        after: unknown;
      }>(
        `SELECT action, actor_type, actor_user_id, entity_type, entity_id,
                host(ip) AS ip, before, after
           FROM audit_log
          WHERE action = 'auth.login_blocked' AND actor_user_id = $1`,
        [userId],
      );
      assert.equal(rows.rowCount, 1);
      const row = rows.rows[0];
      assert.equal(row.action, "auth.login_blocked");
      assert.equal(row.actor_type, "user");
      assert.equal(row.actor_user_id, userId);
      assert.equal(row.entity_type, "user");
      assert.equal(row.entity_id, userId);
      assert.equal(row.ip, ip);
      assert.equal(JSON.stringify({ before: row.before, after: row.after }).includes(email), false);
      assert.equal(JSON.stringify({ before: row.before, after: row.after }).includes("hash-real"), false);
    });
  } finally {
    await pool.end();
  }
});

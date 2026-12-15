/**
 * U3 — concurrencia real de consumo de proof y CASCADE con sesión purgada.
 */
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { after, test } from "node:test";
import type { Pool } from "pg";
import {
  ensureSchemaOnce,
  isHappyPathAvailable,
  openHarnessPool,
  resolveTestDatabaseUrl,
} from "../../scripts/pg-test-harness.mjs";
import { REAUTH_EXPIRED } from "../../src/lib/errors/codes.ts";
import { BusinessError } from "../../src/lib/errors/problem.ts";
import { consumeReauthProof, issueReauthProof } from "../../src/lib/auth/reauth.ts";

const available = isHappyPathAvailable();
const dbTest = available ? test : test.skip;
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

async function seedAdminReal(pool: Pool): Promise<{ userId: string; sessionId: string }> {
  const user = await pool.query<{ id: string }>(
    `INSERT INTO users (email, password_hash, role, status)
     VALUES ($1, 'x', 'admin', 'active') RETURNING id`,
    [`reauth-conc-${randomUUID()}@example.com`],
  );
  const userId = user.rows[0]!.id;
  const session = await pool.query<{ id: string }>(
    `INSERT INTO sessions (user_id, token_hash, expires_at, last_seen_at)
     VALUES ($1, $2, now() + interval '1 day', now()) RETURNING id`,
    [userId, randomBytes(32)],
  );
  return { userId, sessionId: session.rows[0]!.id };
}

async function cleanup(pool: Pool, userId: string, sessionId: string): Promise<void> {
  await pool.query(`DELETE FROM admin_reauth_proofs WHERE user_id = $1`, [userId]);
  await pool.query(`DELETE FROM sessions WHERE id = $1`, [sessionId]);
  await pool.query(`DELETE FROM users WHERE id = $1`, [userId]);
}

dbTest("U3: dos requests concurrentes con el mismo proof → exactamente 1 mutación", async () => {
  const pool = await testPool();
  const { userId, sessionId } = await seedAdminReal(pool);
  try {
    const now = new Date();
    const proof = await issueReauthProof(pool, {
      userId,
      sessionId,
      scope: "payment_qr:publish",
      now,
    });

    const attempt = async () => {
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        const result = await consumeReauthProof(client, {
          proofId: proof.proofId,
          userId,
          sessionId,
          scope: "payment_qr:publish",
          now,
        });
        await client.query("COMMIT");
        return result;
      } catch (error) {
        try {
          await client.query("ROLLBACK");
        } catch {
          /* original manda */
        }
        throw error;
      } finally {
        client.release();
      }
    };

    const settled = await Promise.allSettled([attempt(), attempt()]);
    const fulfilled = settled.filter((s) => s.status === "fulfilled");
    const rejected = settled.filter((s) => s.status === "rejected");
    assert.equal(fulfilled.length, 1);
    assert.equal(rejected.length, 1);
    const reason = (rejected[0] as PromiseRejectedResult).reason;
    assert.ok(reason instanceof BusinessError && reason.code === REAUTH_EXPIRED);

    const row = await pool.query<{ consumed_at: Date | string | null }>(
      `SELECT consumed_at FROM admin_reauth_proofs WHERE id = $1`,
      [proof.proofId],
    );
    assert.ok(row.rows[0]!.consumed_at !== null);
  } finally {
    await cleanup(pool, userId, sessionId);
  }
});

dbTest("U3: proof con sesión purgada desaparece por CASCADE", async () => {
  const pool = await testPool();
  const { userId, sessionId } = await seedAdminReal(pool);
  try {
    const proof = await issueReauthProof(pool, {
      userId,
      sessionId,
      scope: "payment_qr:rollback",
      now: new Date(),
    });
    await pool.query(`DELETE FROM sessions WHERE id = $1`, [sessionId]);
    const row = await pool.query(
      `SELECT 1 FROM admin_reauth_proofs WHERE id = $1`,
      [proof.proofId],
    );
    assert.equal(row.rows.length, 0);
  } finally {
    await pool.query(`DELETE FROM users WHERE id = $1`, [userId]);
  }
});

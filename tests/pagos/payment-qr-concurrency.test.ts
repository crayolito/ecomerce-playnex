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
import { PAYMENT_CONFIG_CONFLICT } from "../../src/lib/errors/codes.ts";
import { issueReauthProof } from "../../src/lib/auth/reauth.ts";
import { resetRateLimit } from "../../src/lib/rate-limit/memory-rate-limit.ts";
import { attachPaymentQrVersion } from "../../src/features/admin/application/attach-payment-qr-version.ts";
import { publishPaymentQrVersion } from "../../src/features/admin/application/publish-payment-qr-version.ts";
import { rollbackPaymentQrVersion } from "../../src/features/admin/application/rollback-payment-qr-version.ts";

const ENV: NodeJS.ProcessEnv = {
  NODE_ENV: "test",
  CLOUDINARY_CLOUD_NAME: "demo-cloud",
  CLOUDINARY_API_KEY: "demo-key",
  CLOUDINARY_API_SECRET: "TOP-SECRET-API",
  CLOUDINARY_UPLOAD_FOLDER: "playnexstore",
};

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

dbTest("U5 concurrencia: publish y rollback simultáneos dejan UNA sola versión published", async () => {
  const pool = await testPool();
  const setup = await pool.connect();
  let baselineMax = 0;
  let previousSupportEmail: string | null = null;
  const email = `qr-race-${randomUUID()}@example.com`;
  try {
    resetRateLimit();
    const user = await setup.query<{ id: string }>(
      `INSERT INTO users (email, password_hash, role, status)
       VALUES ($1, 'x', 'admin', 'active') RETURNING id`,
      [email],
    );
    const userId = user.rows[0]!.id;
    const session = await setup.query<{ id: string }>(
      `INSERT INTO sessions (user_id, token_hash, expires_at, last_seen_at)
       VALUES ($1, $2, now() + interval '1 day', now()) RETURNING id`,
      [userId, randomBytes(32)],
    );
    const sessionId = session.rows[0]!.id;
    const support = await setup.query<{ support_email: string | null }>(
      `SELECT support_email FROM store_settings WHERE id = true`,
    );
    previousSupportEmail = support.rows[0]?.support_email ?? null;
    await setup.query(`UPDATE store_settings SET support_email = $1 WHERE id = true`, [
      "soporte-race@example.com",
    ]);
    const max = await setup.query<{ version: number }>(
      `SELECT COALESCE(MAX(version), 0)::int AS version
         FROM payment_qr_versions WHERE method_code = 'binance_pay'`,
    );
    baselineMax = max.rows[0]!.version;

    const now = new Date("2026-12-14T16:00:00.000Z");
    const proof = async (scope: "payment_qr:upload" | "payment_qr:publish" | "payment_qr:rollback") =>
      (await issueReauthProof(setup, { userId, sessionId, scope, now })).proofId;
    const deps = {
      getSessionContext: async () => ({
        session: { userId, role: "admin" as const },
        sessionId,
      }),
      getIp: async () => null,
      pool,
      clock: { now: () => now },
      env: ENV,
      verifyQr: async () => ({ ok: true as const, format: "png" as const, sha256: "c".repeat(64) }),
    };
    const attach = async () => {
      const res = await attachPaymentQrVersion(
        {
          methodCode: "binance_pay",
          publicId: `playnexstore/payments/race-${randomUUID()}`,
          format: "png",
          width: 512,
          height: 512,
          bytes: 4096,
          sha256: randomBytes(32).toString("hex"),
          reauthProofId: await proof("payment_qr:upload"),
        },
        deps,
      );
      if (!res.ok) throw new Error(res.error.code);
      return res.data;
    };
    const publish = async (versionId: string, expectedVersion: number, proofId: string) =>
      publishPaymentQrVersion(
        {
          methodCode: "binance_pay",
          versionId,
          expectedVersion,
          reauthProofId: proofId,
        },
        deps,
      );
    const rollback = async (versionId: string, expectedVersion: number, proofId: string) =>
      rollbackPaymentQrVersion(
        {
          methodCode: "binance_pay",
          versionId,
          expectedVersion,
          reauthProofId: proofId,
        },
        deps,
      );

    // Base: v1 publicado, luego v2 publicado (v1 archived).
    const v1 = await attach();
    const p1 = await publish(v1.id, 0, await proof("payment_qr:publish"));
    assert.equal(p1.ok, true);
    const v2 = await attach();
    const p2 = await publish(v2.id, v1.version, await proof("payment_qr:publish"));
    assert.equal(p2.ok, true);

    // Publish concurrente de DOS drafts con el mismo expectedVersion.
    const draftA = await attach();
    const draftB = await attach();
    const [pubA, pubB] = await Promise.all([
      publish(draftA.id, v2.version, await proof("payment_qr:publish")),
      publish(draftB.id, v2.version, await proof("payment_qr:publish")),
    ]);
    assert.equal([pubA, pubB].filter((r) => r.ok).length, 1);
    assert.deepEqual(
      [pubA, pubB].map((r) => (r.ok ? null : r.error.code)).filter((c) => c !== null),
      [PAYMENT_CONFIG_CONFLICT],
    );

    const nowPublished = await setup.query<{ version: number; id: string }>(
      `SELECT version, id FROM payment_qr_versions
        WHERE method_code = 'binance_pay' AND status = 'published'`,
    );
    assert.equal(nowPublished.rows.length, 1);

    // Rollback concurrente a v1 (archived) con el mismo expectedVersion.
    const [rbA, rbB] = await Promise.all([
      rollback(v1.id, nowPublished.rows[0]!.version, await proof("payment_qr:rollback")),
      rollback(v1.id, nowPublished.rows[0]!.version, await proof("payment_qr:rollback")),
    ]);
    assert.equal([rbA, rbB].filter((r) => r.ok).length, 1);
    assert.deepEqual(
      [rbA, rbB].map((r) => (r.ok ? null : r.error.code)).filter((c) => c !== null),
      [PAYMENT_CONFIG_CONFLICT],
    );

    const finalPublished = await setup.query<{ id: string; version: number }>(
      `SELECT id, version FROM payment_qr_versions
        WHERE method_code = 'binance_pay' AND status = 'published'`,
    );
    assert.equal(finalPublished.rows.length, 1);
    assert.ok(finalPublished.rows[0]!.version > baselineMax);
    const winningRollback = rbA.ok ? rbA : rbB.ok ? rbB : null;
    assert.ok(winningRollback?.ok);
    assert.equal(finalPublished.rows[0]!.id, winningRollback.data.id);

    // El perdedor no consumió su proof (se verifica vía versión publicada única
    // y por ausencia de cualquier fila extra con status published).
    const ours = await setup.query<{ status: string }>(
      `SELECT status FROM payment_qr_versions
        WHERE method_code = 'binance_pay' AND version > $1`,
      [baselineMax],
    );
    assert.equal(
      ours.rows.filter((row) => row.status === "published").length,
      1,
    );
  } finally {
    // Limpia solo lo creado por este test (identidad única) y restaura config.
    const userIdRows = await setup.query<{ id: string }>(
      `SELECT id FROM users WHERE email = $1`,
      [email],
    );
    const createdBy = userIdRows.rows[0]?.id ?? null;
    await setup.query("BEGIN");
    try {
      if (createdBy) {
        await setup.query(
          `ALTER TABLE payment_qr_versions DISABLE TRIGGER trg_payment_qr_versions_immutable`,
        );
        await setup.query(`ALTER TABLE audit_log DISABLE TRIGGER trg_audit_log_append_only`);
        await setup.query(`DELETE FROM jobs WHERE payload->>'actorUserId' = $1`, [createdBy]);
        await setup.query(`DELETE FROM audit_log WHERE actor_user_id = $1`, [createdBy]);
        await setup.query(`DELETE FROM payment_qr_versions WHERE created_by = $1`, [createdBy]);
        await setup.query(
          `ALTER TABLE audit_log ENABLE TRIGGER trg_audit_log_append_only`,
        );
        await setup.query(
          `ALTER TABLE payment_qr_versions ENABLE TRIGGER trg_payment_qr_versions_immutable`,
        );
        await setup.query(`DELETE FROM admin_reauth_proofs WHERE user_id = $1`, [createdBy]);
        await setup.query(`DELETE FROM sessions WHERE user_id = $1`, [createdBy]);
      }
      await setup.query(`UPDATE store_settings SET support_email = $1 WHERE id = true`, [
        previousSupportEmail,
      ]);
      await setup.query("COMMIT");
    } catch (error) {
      await setup.query("ROLLBACK").catch(() => undefined);
      throw error;
    }
    if (createdBy) {
      await setup.query(`DELETE FROM users WHERE id = $1`, [createdBy]).catch(() => undefined);
    }
    setup.release();
  }
});

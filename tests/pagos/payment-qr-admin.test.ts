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
import {
  FORBIDDEN,
  IMAGE_UPLOAD_NOT_CONFIGURED,
  PAYMENT_ALERT_NOT_CONFIGURED,
  PAYMENT_CONFIG_CONFLICT,
  PAYMENT_CONFIG_UNAVAILABLE,
  PAYMENT_QR_INVALID,
  PAYMENT_QR_NOT_FOUND,
  UNAUTHENTICATED,
  VALIDATION_FAILED,
} from "../../src/lib/errors/codes.ts";
import { issueReauthProof } from "../../src/lib/auth/reauth.ts";
import { resetRateLimit } from "../../src/lib/rate-limit/memory-rate-limit.ts";
import { attachPaymentQrVersion } from "../../src/features/admin/application/attach-payment-qr-version.ts";
import { publishPaymentQrVersion } from "../../src/features/admin/application/publish-payment-qr-version.ts";
import { rollbackPaymentQrVersion } from "../../src/features/admin/application/rollback-payment-qr-version.ts";
import { listPaymentQrVersions } from "../../src/features/admin/application/list-payment-qr-versions.ts";
import { servePaymentQrPreview } from "../../src/features/admin/application/serve-payment-qr-preview.ts";
import { withSavepointPool } from "../helpers/pg-savepoint-pool.ts";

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

async function seedAdmin(
  client: import("pg").PoolClient,
): Promise<{ userId: string; sessionId: string; email: string }> {
  const email = `qr-admin-${randomUUID()}@example.com`;
  const user = await client.query<{ id: string }>(
    `INSERT INTO users (email, password_hash, role, status)
     VALUES ($1, 'x', 'admin', 'active') RETURNING id`,
    [email],
  );
  const userId = user.rows[0]!.id;
  const session = await client.query<{ id: string }>(
    `INSERT INTO sessions (user_id, token_hash, expires_at, last_seen_at)
     VALUES ($1, $2, now() + interval '1 day', now()) RETURNING id`,
    [userId, randomBytes(32)],
  );
  return { userId, sessionId: session.rows[0]!.id, email };
}

async function shaHex(): Promise<string> {
  return randomBytes(32).toString("hex");
}

dbTest("U5.2/5.6: adjuntar valida bordes sin crear versión; support_email, audit fallido y preview", async () => {
  const pool = await testPool();
  await withSavepointPool(pool, async (dbPool, client) => {
    resetRateLimit();
    const { userId, sessionId } = await seedAdmin(client);
    const now = new Date("2026-12-14T15:00:00.000Z");
    await client.query(`UPDATE store_settings SET support_email = $1 WHERE id = true`, [
      "soporte-admin@example.com",
    ]);
    const baseSession = async () => ({
      session: { userId, role: "admin" as const },
      sessionId,
    });
    const depsBase = {
      getSessionContext: baseSession,
      getIp: async () => "203.0.113.40",
      pool: dbPool,
      clock: { now: () => now },
      env: ENV,
    };
    const proof = async (scope: "payment_qr:upload" | "payment_qr:publish" | "payment_qr:rollback") =>
      (await issueReauthProof(client, { userId, sessionId, scope, now })).proofId;

    const validInput = (overrides: Record<string, unknown> = {}) => ({
      methodCode: "binance_pay",
      publicId: `playnexstore/payments/qr-${randomUUID()}`,
      format: "png",
      width: 512,
      height: 512,
      bytes: 10_000,
      sha256: "a".repeat(64),
      ...overrides,
    });

    const initialCount = await client.query<{ count: string }>(
      `SELECT count(*)::text AS count FROM payment_qr_versions WHERE method_code = 'binance_pay'`,
    );
    const invalidCases: Array<{ input: Record<string, unknown>; code: string }> = [
      { input: validInput({ format: "webp" }), code: PAYMENT_QR_INVALID },
      { input: validInput({ format: "gif" }), code: PAYMENT_QR_INVALID },
      { input: validInput({ bytes: 0 }), code: PAYMENT_QR_INVALID },
      { input: validInput({ bytes: 5_242_881 }), code: PAYMENT_QR_INVALID },
      { input: validInput({ width: 255 }), code: PAYMENT_QR_INVALID },
      { input: validInput({ width: 4097 }), code: PAYMENT_QR_INVALID },
      { input: validInput({ height: 255 }), code: PAYMENT_QR_INVALID },
      { input: validInput({ height: 4097 }), code: PAYMENT_QR_INVALID },
      {
        input: validInput({ publicId: "playnexstore/payments/../secret" }),
        code: PAYMENT_QR_INVALID,
      },
      {
        input: validInput({ publicId: "/playnexstore/payments/qr" }),
        code: PAYMENT_QR_INVALID,
      },
      {
        input: validInput({ publicId: "other-folder/payments/qr" }),
        code: PAYMENT_QR_INVALID,
      },
      { input: validInput({ sha256: "not-hex" }), code: PAYMENT_QR_INVALID },
      { input: validInput({ status: "published" }), code: VALIDATION_FAILED },
      { input: validInput({ created_by: randomUUID() }), code: VALIDATION_FAILED },
      { input: validInput({ methodCode: "qr_bob" }), code: VALIDATION_FAILED },
    ];
    for (const testCase of invalidCases) {
      const res = await attachPaymentQrVersion(
        { ...testCase.input, reauthProofId: await proof("payment_qr:upload") },
        depsBase,
      );
      assert.equal(res.ok, false, JSON.stringify(testCase.input));
      if (!res.ok) assert.equal(res.error.code, testCase.code, JSON.stringify(testCase.input));
    }
    const afterInvalid = await client.query<{ count: string }>(
      `SELECT count(*)::text AS count FROM payment_qr_versions WHERE method_code = 'binance_pay'`,
    );
    assert.equal(afterInvalid.rows[0]!.count, initialCount.rows[0]!.count);

    // Borde válido: 256x256, 4096x4096 y 5 MB exactos se aceptan.
    for (const dims of [
      { width: 256, height: 256, bytes: 1 },
      { width: 4096, height: 4096, bytes: 5_242_880 },
    ]) {
      const res = await attachPaymentQrVersion(
        {
          ...validInput(dims),
          reauthProofId: await proof("payment_qr:upload"),
        },
        depsBase,
      );
      assert.equal(res.ok, true, JSON.stringify(dims));
      if (res.ok) {
        assert.equal(res.data.status, "draft");
        const audit = await client.query<{ action: string; after: Record<string, unknown> }>(
          `SELECT action, after FROM audit_log WHERE entity_id = $1`,
          [res.data.id],
        );
        assert.equal(audit.rows[0]!.action, "payments.qr.version.create");
        assert.equal(audit.rows[0]!.after.status, "draft");
        assert.equal(audit.rows[0]!.after.sha256, res.data.sha256Hex);
      }
    }

    // Sin support_email → 503, rollback total y proof no consumido.
    await client.query(`UPDATE store_settings SET support_email = NULL WHERE id = true`);
    const countBeforeNoSupport = await client.query<{ count: string }>(
      `SELECT count(*)::text AS count FROM payment_qr_versions WHERE method_code = 'binance_pay'`,
    );
    const noSupportProof = await proof("payment_qr:upload");
    const noSupport = await attachPaymentQrVersion(
      { ...validInput(), reauthProofId: noSupportProof },
      depsBase,
    );
    assert.equal(noSupport.ok, false);
    if (!noSupport.ok) assert.equal(noSupport.error.code, PAYMENT_ALERT_NOT_CONFIGURED);
    const countAfterNoSupport = await client.query<{ count: string }>(
      `SELECT count(*)::text AS count FROM payment_qr_versions WHERE method_code = 'binance_pay'`,
    );
    assert.equal(countAfterNoSupport.rows[0]!.count, countBeforeNoSupport.rows[0]!.count);
    const noSupportProofRow = await client.query<{ consumed_at: Date | null }>(
      `SELECT consumed_at FROM admin_reauth_proofs WHERE id = $1`,
      [noSupportProof],
    );
    assert.equal(noSupportProofRow.rows[0]!.consumed_at, null);
    await client.query(`UPDATE store_settings SET support_email = $1 WHERE id = true`, [
      "soporte-admin@example.com",
    ]);

    // Audit forzado a fallar → rollback total (QR sin cambio, sin job, proof intacto).
    const jobsBeforeAuditFail = await client.query<{ count: string }>(
      `SELECT count(*)::text AS count FROM jobs WHERE type = 'seguridad.payment_config_changed'`,
    );
    await client.query(`
      CREATE OR REPLACE FUNCTION test_fail_qr_audit() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        IF NEW.action = 'payments.qr.version.create' THEN
          RAISE EXCEPTION 'qr audit test failure';
        END IF;
        RETURN NEW;
      END; $$;
      CREATE TRIGGER test_fail_qr_audit_trg
      BEFORE INSERT ON audit_log
      FOR EACH ROW EXECUTE FUNCTION test_fail_qr_audit();
    `);
    try {
      const auditFailProof = await proof("payment_qr:upload");
      const auditFail = await attachPaymentQrVersion(
        { ...validInput(), reauthProofId: auditFailProof },
        depsBase,
      );
      assert.equal(auditFail.ok, false);
      if (!auditFail.ok) assert.equal(auditFail.error.code, PAYMENT_CONFIG_UNAVAILABLE);
      const proofRow = await client.query<{ consumed_at: Date | null }>(
        `SELECT consumed_at FROM admin_reauth_proofs WHERE id = $1`,
        [auditFailProof],
      );
      assert.equal(proofRow.rows[0]!.consumed_at, null);
    } finally {
      await client.query(
        `DROP TRIGGER IF EXISTS test_fail_qr_audit_trg ON audit_log;
         DROP FUNCTION IF EXISTS test_fail_qr_audit();`,
      );
    }
    const countAfterAuditFail = await client.query<{ count: string }>(
      `SELECT count(*)::text AS count FROM payment_qr_versions WHERE method_code = 'binance_pay'`,
    );
    assert.equal(countAfterAuditFail.rows[0]!.count, countBeforeNoSupport.rows[0]!.count);
    const jobsAfterAuditFail = await client.query<{ count: string }>(
      `SELECT count(*)::text AS count FROM jobs WHERE type = 'seguridad.payment_config_changed'`,
    );
    assert.equal(jobsAfterAuditFail.rows[0]!.count, jobsBeforeAuditFail.rows[0]!.count);

    // Preview: authz, versión inexistente, config ausente y URL determinística.
    const attached = await attachPaymentQrVersion(
      { ...validInput(), reauthProofId: await proof("payment_qr:upload") },
      depsBase,
    );
    assert.equal(attached.ok, true);
    if (!attached.ok) return;
    const unauth = await servePaymentQrPreview(
      { methodCode: "binance_pay", version: attached.data.version },
      {
        getSessionContext: async () => null,
        getIp: async () => null,
        db: client,
        env: ENV,
      },
    );
    assert.equal(unauth.ok, false);
    if (!unauth.ok) assert.equal(unauth.error.code, UNAUTHENTICATED);
    const buyer = await servePaymentQrPreview(
      { methodCode: "binance_pay", version: attached.data.version },
      {
        getSessionContext: async () => ({
          session: { userId: randomUUID(), role: "customer" as const },
          sessionId: randomUUID(),
        }),
        getIp: async () => null,
        db: client,
        env: ENV,
      },
    );
    assert.equal(buyer.ok, false);
    if (!buyer.ok) assert.equal(buyer.error.code, FORBIDDEN);
    const notFound = await servePaymentQrPreview(
      { methodCode: "binance_pay", version: 999_999 },
      { getSessionContext: baseSession, getIp: async () => null, db: client, env: ENV },
    );
    assert.equal(notFound.ok, false);
    if (!notFound.ok) assert.equal(notFound.error.code, PAYMENT_QR_NOT_FOUND);
    const noConfig = await servePaymentQrPreview(
      { methodCode: "binance_pay", version: attached.data.version },
      { getSessionContext: baseSession, getIp: async () => null, db: client, env: {} },
    );
    assert.equal(noConfig.ok, false);
    if (!noConfig.ok) assert.equal(noConfig.error.code, IMAGE_UPLOAD_NOT_CONFIGURED);
    const preview = await servePaymentQrPreview(
      { methodCode: "binance_pay", version: attached.data.version },
      { getSessionContext: baseSession, getIp: async () => null, db: client, env: ENV },
    );
    assert.equal(preview.ok, true);
    if (!preview.ok) return;
    assert.equal(
      preview.data.url,
      `https://res.cloudinary.com/demo-cloud/image/upload/f_auto,q_auto/v${attached.data.version}/${attached.data.publicId}.png`,
    );
    assert.equal(preview.data.status, "draft");
    assert.ok(!JSON.stringify(preview).includes("TOP-SECRET-API"));
  });
});

dbTest("U5.3/5.4/5.6: publicar, archivar, rollback crea nueva versión y audita/job por transición", async () => {
  const pool = await testPool();
  await withSavepointPool(pool, async (dbPool, client) => {
    resetRateLimit();
    const { userId, sessionId } = await seedAdmin(client);
    const now = new Date("2026-12-14T15:00:00.000Z");
    await client.query(`UPDATE store_settings SET support_email = $1 WHERE id = true`, [
      "soporte-flujo@example.com",
    ]);
    const depsBase = {
      getSessionContext: async () => ({
        session: { userId, role: "admin" as const },
        sessionId,
      }),
      getIp: async () => "203.0.113.50",
      pool: dbPool,
      clock: { now: () => now },
      env: ENV,
      verifyQr: async () => ({ ok: true as const, format: "png" as const, sha256: "b".repeat(64) }),
    };
    const proof = async (scope: "payment_qr:upload" | "payment_qr:publish" | "payment_qr:rollback") =>
      (await issueReauthProof(client, { userId, sessionId, scope, now })).proofId;
    const auditCount = async (action: string) =>
      Number(
        (
          await client.query<{ count: string }>(
            `SELECT count(*)::text AS count FROM audit_log WHERE action = $1`,
            [action],
          )
        ).rows[0]!.count,
      );
    const jobCount = async () =>
      Number(
        (
          await client.query<{ count: string }>(
            `SELECT count(*)::text AS count FROM jobs WHERE type = 'seguridad.payment_config_changed'`,
          )
        ).rows[0]!.count,
      );
    const publishedVersion = async () => {
      const res = await client.query<{ version: number }>(
        `SELECT version FROM payment_qr_versions
          WHERE method_code = 'binance_pay' AND status = 'published' LIMIT 1`,
      );
      return res.rows[0]?.version ?? 0;
    };

    const attach = () =>
      attachPaymentQrVersion(
        {
          methodCode: "binance_pay",
          publicId: `playnexstore/payments/qr-${randomUUID()}`,
          format: "png",
          width: 512,
          height: 512,
          bytes: 2048,
          sha256: randomBytes(32).toString("hex"),
          reauthProofId: undefined,
        },
        depsBase,
      );
    // helper con proof fresco
    const attachFresh = async (sha: string, publicId: string) =>
      attachPaymentQrVersion(
        {
          methodCode: "binance_pay",
          publicId,
          format: "png",
          width: 512,
          height: 512,
          bytes: 2048,
          sha256: sha,
          reauthProofId: await proof("payment_qr:upload"),
        },
        depsBase,
      );

    const sha1 = await shaHex();
    const publicId1 = `playnexstore/payments/qr-${randomUUID()}`;
    const v1 = await attachFresh(sha1, publicId1);
    assert.equal(v1.ok, true);
    if (!v1.ok) return;

    const createBefore = await auditCount("payments.qr.version.create");
    const publishBefore = await auditCount("payments.qr.publish");
    const rollbackBefore = await auditCount("payments.qr.rollback");
    const jobsBefore = await jobCount();

    const createdAudit = await client.query<{ after: Record<string, unknown> }>(
      `SELECT after FROM audit_log WHERE entity_id = $1 AND action = 'payments.qr.version.create'`,
      [v1.data.id],
    );
    assert.equal(createdAudit.rows[0]!.after.sha256, sha1);

    const p1 = await publishPaymentQrVersion(
      {
        methodCode: "binance_pay",
        versionId: v1.data.id,
        expectedVersion: await publishedVersion(),
        reauthProofId: await proof("payment_qr:publish"),
      },
      depsBase,
    );
    assert.equal(p1.ok, true);
    if (!p1.ok) return;
    assert.equal(p1.data.status, "published");

    const sha2 = await shaHex();
    const v2 = await attachFresh(sha2, `playnexstore/payments/qr-${randomUUID()}`);
    assert.equal(v2.ok, true);
    if (!v2.ok) return;
    const p2 = await publishPaymentQrVersion(
      {
        methodCode: "binance_pay",
        versionId: v2.data.id,
        expectedVersion: v1.data.version,
        reauthProofId: await proof("payment_qr:publish"),
      },
      depsBase,
    );
    assert.equal(p2.ok, true);
    if (!p2.ok) return;
    const v1Archived = await client.query<{ status: string; archived_at: Date | null }>(
      `SELECT status, archived_at FROM payment_qr_versions WHERE id = $1`,
      [v1.data.id],
    );
    assert.equal(v1Archived.rows[0]!.status, "archived");
    assert.ok(v1Archived.rows[0]!.archived_at !== null);

    // Rollback sobre v1 archived → nueva fila max+1 published con mismo asset.
    const rb = await rollbackPaymentQrVersion(
      {
        methodCode: "binance_pay",
        versionId: v1.data.id,
        expectedVersion: v2.data.version,
        reauthProofId: await proof("payment_qr:rollback"),
      },
      depsBase,
    );
    assert.equal(rb.ok, true);
    if (!rb.ok) return;
    assert.equal(rb.data.status, "published");
    assert.equal(rb.data.publicId, publicId1);
    assert.equal(rb.data.sha256Hex, sha1);
    assert.equal(rb.data.version, v2.data.version + 1);
    assert.notEqual(rb.data.id, v1.data.id);
    const publishedRows = await client.query<{ id: string; version: number }>(
      `SELECT id, version FROM payment_qr_versions
        WHERE method_code = 'binance_pay' AND status = 'published'`,
    );
    assert.equal(publishedRows.rows.length, 1);
    assert.equal(publishedRows.rows[0]!.id, rb.data.id);
    const v2Row = await client.query<{ status: string }>(
      `SELECT status FROM payment_qr_versions WHERE id = $1`,
      [v2.data.id],
    );
    assert.equal(v2Row.rows[0]!.status, "archived");

    // Rollback a versión no archived o de otro método/inexistente.
    const proofBadRollback = await proof("payment_qr:rollback");
    const badRollback = await rollbackPaymentQrVersion(
      {
        methodCode: "binance_pay",
        versionId: rb.data.id, // published, no archived
        expectedVersion: rb.data.version,
        reauthProofId: proofBadRollback,
      },
      depsBase,
    );
    assert.equal(badRollback.ok, false);
    if (!badRollback.ok) assert.equal(badRollback.error.code, PAYMENT_CONFIG_CONFLICT);
    const proofBadRow = await client.query<{ consumed_at: Date | null }>(
      `SELECT consumed_at FROM admin_reauth_proofs WHERE id = $1`,
      [proofBadRollback],
    );
    assert.equal(proofBadRow.rows[0]!.consumed_at, null);

    // expectedVersion desactualizado en rollback → 409 sin escritura.
    const staleRollback = await rollbackPaymentQrVersion(
      {
        methodCode: "binance_pay",
        versionId: v1.data.id,
        expectedVersion: v2.data.version,
        reauthProofId: await proof("payment_qr:rollback"),
      },
      depsBase,
    );
    assert.equal(staleRollback.ok, false);
    if (!staleRollback.ok) assert.equal(staleRollback.error.code, PAYMENT_CONFIG_CONFLICT);
    const stillOne = await client.query<{ count: string }>(
      `SELECT count(*)::text AS count FROM payment_qr_versions
        WHERE method_code = 'binance_pay' AND status = 'published'`,
    );
    assert.equal(stillOne.rows[0]!.count, "1");

    // Exactamente 1 audit y 1 job por transición exitosa (attach1, publish1, attach2, publish2, rollback).
    assert.equal(await auditCount("payments.qr.version.create"), createBefore + 1);
    assert.equal(await auditCount("payments.qr.publish"), publishBefore + 2);
    assert.equal(await auditCount("payments.qr.rollback"), rollbackBefore + 1);
    assert.equal(await jobCount(), jobsBefore + 4);
    const rollbackAudit = await client.query<{
      action: string;
      before: Record<string, unknown>;
      after: Record<string, unknown>;
    }>(
      `SELECT action, before, after FROM audit_log WHERE entity_id = $1`,
      [rb.data.id],
    );
    assert.equal(rollbackAudit.rows.length, 1);
    assert.equal(rollbackAudit.rows[0]!.action, "payments.qr.rollback");
    assert.equal(rollbackAudit.rows[0]!.after.version, rb.data.version);
    assert.equal(rollbackAudit.rows[0]!.after.sourceVersion, v1.data.version);
    assert.equal(rollbackAudit.rows[0]!.after.sha256, sha1);
    assert.equal(rollbackAudit.rows[0]!.before.status, "archived");

    const rollbackJobs = await client.query<{ payload: Record<string, unknown> }>(
      `SELECT payload FROM jobs
        WHERE type = 'seguridad.payment_config_changed'
          AND payload->>'change' = 'rollback'`,
    );
    assert.ok(rollbackJobs.rows.length >= 1);
    assert.equal(
      rollbackJobs.rows[rollbackJobs.rows.length - 1]!.payload.version,
      rb.data.version,
    );
    assert.equal(rollbackJobs.rows[rollbackJobs.rows.length - 1]!.payload.sha256, sha1);
    void attach;
  });
});

dbTest("U5.5: historial paginado 20/página con cursor, labels y sin secretos", async () => {
  const pool = await testPool();
  await withSavepointPool(pool, async (dbPool, client) => {
    resetRateLimit();
    const { userId, sessionId, email } = await seedAdmin(client);
    const now = new Date("2026-12-14T15:00:00.000Z");
    const maxRes = await client.query<{ version: number }>(
      `SELECT COALESCE(MAX(version), 0)::int AS version
         FROM payment_qr_versions WHERE method_code = 'binance_pay'`,
    );
    const baseVersion = maxRes.rows[0]!.version;
    for (let i = 1; i <= 25; i += 1) {
      await client.query(
        `INSERT INTO payment_qr_versions
           (method_code, version, status, public_id, format, width, height, bytes,
            sha256, created_by, created_at)
         VALUES ('binance_pay', $1, 'draft', $2, 'png', 512, 512, 1000, $3, $4, $5::timestamptz)`,
        [
          baseVersion + i,
          `playnexstore/payments/hist-${randomUUID()}`,
          randomBytes(32),
          userId,
          now.toISOString(),
        ],
      );
    }
    const deps = {
      getSessionContext: async () => ({
        session: { userId, role: "admin" as const },
        sessionId,
      }),
      getIp: async () => null,
      pool: dbPool,
      clock: { now: () => now },
    };
    const page1 = await listPaymentQrVersions(
      { methodCode: "binance_pay" },
      deps,
    );
    assert.equal(page1.ok, true);
    if (!page1.ok) return;
    assert.equal(page1.data.items.length, 20);
    assert.equal(page1.data.items[0]!.version, baseVersion + 25);
    assert.equal(page1.data.items[19]!.version, baseVersion + 6);
    assert.equal(page1.data.nextCursor, baseVersion + 6);
    assert.equal(page1.data.items[0]!.status, "draft");
    assert.equal(page1.data.items[0]!.createdByLabel?.includes("•"), true);
    assert.ok(!page1.data.items[0]!.createdByLabel?.includes(email));
    assert.match(page1.data.items[0]!.createdByLabel ?? "", /^q•+@example\.com$/);
    assert.equal(page1.data.items[0]!.createdByLabel, `${email.slice(0, 1)}${"•".repeat(email.slice(0, email.indexOf("@")).length - 1)}${email.slice(email.indexOf("@"))}`);
    assert.equal(page1.data.items[0]!.sha256Hex.length, 64);
    assert.ok(!JSON.stringify(page1).includes("value_enc"));

    const page2 = await listPaymentQrVersions(
      { methodCode: "binance_pay", cursor: page1.data.nextCursor },
      deps,
    );
    assert.equal(page2.ok, true);
    if (!page2.ok) return;
    assert.equal(page2.data.items.length, 5);
    assert.equal(page2.data.items[0]!.version, baseVersion + 5);
    assert.equal(page2.data.items[4]!.version, baseVersion + 1);
    assert.equal(page2.data.nextCursor, null);

    const bad = await listPaymentQrVersions(
      { methodCode: "binance_pay", cursor: 0 },
      deps,
    );
    assert.equal(bad.ok, false);
    if (!bad.ok) assert.equal(bad.error.code, VALIDATION_FAILED);
  });
});

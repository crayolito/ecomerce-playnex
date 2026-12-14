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
  IMAGE_UPLOAD_NOT_CONFIGURED,
  PAYMENT_CONFIG_CONFLICT,
  PAYMENT_QR_INVALID,
} from "../../src/lib/errors/codes.ts";
import {
  sha256Hex,
  PNG_SIGNATURE,
} from "../../src/features/payments/domain/qr-image-validation.ts";
import {
  verifyPaymentQrBytes,
  type VerifyPaymentQrFetch,
} from "../../src/features/admin/application/verify-payment-qr-bytes.ts";
import { attachPaymentQrVersion } from "../../src/features/admin/application/attach-payment-qr-version.ts";
import { publishPaymentQrVersion } from "../../src/features/admin/application/publish-payment-qr-version.ts";
import { issueReauthProof } from "../../src/lib/auth/reauth.ts";
import { resetRateLimit } from "../../src/lib/rate-limit/memory-rate-limit.ts";
import { withSavepointPool } from "../helpers/pg-savepoint-pool.ts";

const ENV: NodeJS.ProcessEnv = {
  NODE_ENV: "test",
  CLOUDINARY_CLOUD_NAME: "demo-cloud",
  CLOUDINARY_API_KEY: "demo-key",
  CLOUDINARY_API_SECRET: "TOP-SECRET-API",
  CLOUDINARY_UPLOAD_FOLDER: "playnexstore",
};

function pngBytes(extra = "png-payload"): Uint8Array {
  return Buffer.concat([
    Buffer.from(PNG_SIGNATURE),
    Buffer.from([0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]),
    Buffer.from(extra),
  ]);
}

function jpegBytes(): Uint8Array {
  return Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46]);
}

function mockResponse(
  bytes: Uint8Array,
  opts: { status?: number; headers?: Record<string, string> } = {},
) {
  let sent = false;
  return {
    status: opts.status ?? 200,
    ok: (opts.status ?? 200) >= 200 && (opts.status ?? 200) < 300,
    headers: {
      get: (name: string) => {
        const key = name.toLowerCase();
        for (const [k, v] of Object.entries(opts.headers ?? {})) {
          if (k.toLowerCase() === key) return v;
        }
        return null;
      },
    },
    body: {
      getReader: () => ({
        closed: Promise.resolve(),
        read: async () =>
          sent ? { done: true as const, value: undefined } : ((sent = true), { done: false as const, value: bytes }),
        cancel: async () => undefined,
        releaseLock: () => undefined,
      }),
    },
  };
}

test("U5.3 AC-PC-30: PNG y JPEG válidos pasan verificando host fijo, redirect:error y sha256", async () => {
  for (const [bytes, ext, expectedFormat] of [
    [pngBytes(), "png", "png"],
    [jpegBytes(), "jpg", "jpeg"],
  ] as const) {
    const calls: Array<{ url: string; init: { method: string; redirect: string; signal: AbortSignal } }> = [];
    const fetchImpl: VerifyPaymentQrFetch = async (url, init) => {
      calls.push({ url, init });
      return mockResponse(bytes);
    };
    const result = await verifyPaymentQrBytes(
      {
        publicId: `playnexstore/payments/qr-${randomUUID()}`,
        expectedSha256: sha256Hex(bytes),
        format: ext,
      },
      { env: ENV, fetchImpl },
    );
    assert.equal(result.ok, true);
    if (!result.ok) return;
    assert.equal(result.format, expectedFormat);
    assert.equal(result.sha256, sha256Hex(bytes));
    assert.equal(calls.length, 1);
    assert.ok(calls[0]!.url.startsWith("https://res.cloudinary.com/demo-cloud/image/upload/"));
    assert.ok(calls[0]!.url.includes(`/playnexstore/payments/qr-`));
    assert.ok(!calls[0]!.url.includes("f_auto"));
    assert.equal(calls[0]!.init.method, "GET");
    assert.equal(calls[0]!.init.redirect, "error");
    assert.ok(calls[0]!.init.signal instanceof AbortSignal);
  }
});

test("U5.3 AC-PC-30: WebP/HTML/SVG, redirección, timeout, tope, hash distinto y red fallan cerrado", async () => {
  const publicId = "playnexstore/payments/qr-test";
  const webp = Buffer.from("RIFF\x24\x00\x00\x00WEBPVP8 ", "binary");
  const html = Buffer.from("<html><body>not an image</body></html>");
  const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>');
  for (const bad of [webp, html, svg]) {
    let called = false;
    const res = await verifyPaymentQrBytes(
      { publicId, expectedSha256: sha256Hex(bad), format: "png" },
      {
        env: ENV,
        fetchImpl: async () => {
          called = true;
          return mockResponse(bad);
        },
      },
    );
    assert.equal(res.ok, false);
    if (!res.ok) {
      assert.equal(res.code, PAYMENT_QR_INVALID);
      assert.equal(res.reason, "signature");
    }
    assert.equal(called, true);
  }

  const valid = pngBytes();
  const validSha = sha256Hex(valid);

  // Redirección 3xx rechazada.
  const redirect = await verifyPaymentQrBytes(
    { publicId, expectedSha256: validSha, format: "png" },
    { env: ENV, fetchImpl: async () => mockResponse(valid, { status: 302 }) },
  );
  assert.equal(redirect.ok, false);
  if (!redirect.ok) {
    assert.equal(redirect.code, PAYMENT_QR_INVALID);
    assert.equal(redirect.reason, "redirect");
  }

  // Timeout acotado (inyectado corto para test).
  const timeout = await verifyPaymentQrBytes(
    { publicId, expectedSha256: validSha, format: "png" },
    {
      env: ENV,
      timeoutMs: 25,
      fetchImpl: () => new Promise(() => undefined),
    },
  );
  assert.equal(timeout.ok, false);
  if (!timeout.ok) {
    assert.equal(timeout.code, PAYMENT_QR_INVALID);
    assert.equal(timeout.reason, "timeout");
  }

  // Tope por content-length y por stream con cancelación.
  const tooLargeHeader = await verifyPaymentQrBytes(
    { publicId, expectedSha256: validSha, format: "png" },
    {
      env: ENV,
      maxBytes: 10,
      fetchImpl: async () =>
        mockResponse(valid, { headers: { "content-length": "999999" } }),
    },
  );
  assert.equal(tooLargeHeader.ok, false);
  if (!tooLargeHeader.ok) assert.equal(tooLargeHeader.reason, "too_large");

  let cancelled = false;
  const tooLargeStream = await verifyPaymentQrBytes(
    { publicId, expectedSha256: validSha, format: "png" },
    {
      env: ENV,
      maxBytes: 16,
      fetchImpl: async () => ({
        status: 200,
        ok: true,
        headers: { get: () => null },
        body: {
          getReader: () => ({
            closed: Promise.resolve(),
            read: async () => ({ done: false as const, value: new Uint8Array(32) }),
            cancel: async () => {
              cancelled = true;
            },
            releaseLock: () => undefined,
          }),
        },
      }),
    },
  );
  assert.equal(tooLargeStream.ok, false);
  if (!tooLargeStream.ok) assert.equal(tooLargeStream.reason, "too_large");
  assert.equal(cancelled, true);

  // sha256 distinto.
  const mismatch = await verifyPaymentQrBytes(
    { publicId, expectedSha256: "0".repeat(64), format: "png" },
    { env: ENV, fetchImpl: async () => mockResponse(valid) },
  );
  assert.equal(mismatch.ok, false);
  if (!mismatch.ok) {
    assert.equal(mismatch.code, PAYMENT_QR_INVALID);
    assert.equal(mismatch.reason, "hash_mismatch");
  }

  // Red caída / HTTP no-200.
  const network = await verifyPaymentQrBytes(
    { publicId, expectedSha256: validSha, format: "png" },
    {
      env: ENV,
      fetchImpl: async () => {
        throw new Error("network down");
      },
    },
  );
  assert.equal(network.ok, false);
  if (!network.ok) assert.equal(network.reason, "network");

  const http404 = await verifyPaymentQrBytes(
    { publicId, expectedSha256: validSha, format: "png" },
    { env: ENV, fetchImpl: async () => mockResponse(valid, { status: 404 }) },
  );
  assert.equal(http404.ok, false);
  if (!http404.ok) assert.equal(http404.reason, "http_status");
});

test("U5.3 AC-PC-30: public_id inválido/host no permitido/config ausente no disparan fetch", async () => {
  let called = false;
  const fetchImpl: VerifyPaymentQrFetch = async () => {
    called = true;
    return mockResponse(pngBytes());
  };
  for (const badPublicId of [
    "other-folder/payments/qr",
    "playnexstore/payments/../secret",
    "https://evil.example/qr",
    "/playnexstore/payments/qr",
    "playnexstore/payments/qr?x=1",
  ]) {
    const res = await verifyPaymentQrBytes(
      {
        publicId: badPublicId,
        expectedSha256: "a".repeat(64),
        format: "png",
      },
      { env: ENV, fetchImpl },
    );
    assert.equal(res.ok, false);
    if (!res.ok) {
      assert.equal(res.code, PAYMENT_QR_INVALID);
      assert.equal(res.reason, "public_id");
    }
  }
  assert.equal(called, false);

  const badCloud = await verifyPaymentQrBytes(
    {
      publicId: "playnexstore/payments/qr",
      expectedSha256: "a".repeat(64),
      format: "png",
    },
    {
      env: { ...ENV, CLOUDINARY_CLOUD_NAME: "evil.example.com" },
      fetchImpl,
    },
  );
  assert.equal(badCloud.ok, false);
  if (!badCloud.ok) {
    assert.equal(badCloud.code, IMAGE_UPLOAD_NOT_CONFIGURED);
    assert.equal(badCloud.reason, "config");
  }
  assert.equal(called, false);

  const badFormat = await verifyPaymentQrBytes(
    {
      publicId: "playnexstore/payments/qr",
      expectedSha256: "a".repeat(64),
      format: "webp",
    },
    { env: ENV, fetchImpl },
  );
  assert.equal(badFormat.ok, false);
  if (!badFormat.ok) {
    assert.equal(badFormat.code, PAYMENT_QR_INVALID);
    assert.equal(badFormat.reason, "format");
  }
  assert.equal(called, false);
});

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
): Promise<{ userId: string; sessionId: string }> {
  const user = await client.query<{ id: string }>(
    `INSERT INTO users (email, password_hash, role, status)
     VALUES ($1, 'x', 'admin', 'active') RETURNING id`,
    [`qr-verify-${randomUUID()}@example.com`],
  );
  const userId = user.rows[0]!.id;
  const session = await client.query<{ id: string }>(
    `INSERT INTO sessions (user_id, token_hash, expires_at, last_seen_at)
     VALUES ($1, $2, now() + interval '1 day', now()) RETURNING id`,
    [userId, randomBytes(32)],
  );
  return { userId, sessionId: session.rows[0]!.id };
}

dbTest("U5.3: publicar verifica bytes antes de mutar; fallo deja draft, sin audit/correo y proof intacto; éxito publica", async () => {
  const pool = await testPool();
  await withSavepointPool(pool, async (dbPool, client) => {
    resetRateLimit();
    const { userId, sessionId } = await seedAdmin(client);
    const now = new Date("2026-12-14T15:00:00.000Z");
    await client.query(`UPDATE store_settings SET support_email = $1 WHERE id = true`, [
      "soporte-qr@example.com",
    ]);
    const depsBase = {
      getSessionContext: async () => ({
        session: { userId, role: "admin" as const },
        sessionId,
      }),
      getIp: async () => "203.0.113.30",
      pool: dbPool,
      clock: { now: () => now },
      env: ENV,
    };
    const proofUpload = await issueReauthProof(client, {
      userId,
      sessionId,
      scope: "payment_qr:upload",
      now,
    });
    const bytes = pngBytes(`qr-asset-${randomUUID()}`);
    const attached = await attachPaymentQrVersion(
      {
        methodCode: "binance_pay",
        publicId: `playnexstore/payments/qr-${randomUUID()}`,
        format: "png",
        width: 512,
        height: 512,
        bytes: bytes.byteLength,
        sha256: sha256Hex(bytes),
        reauthProofId: proofUpload.proofId,
      },
      depsBase,
    );
    assert.equal(attached.ok, true);
    if (!attached.ok) return;
    const draftId = attached.data.id;
    const baselinePublished = await client.query<{ version: number | null }>(
      `SELECT MAX(version) FILTER (WHERE status = 'published') AS version
         FROM payment_qr_versions WHERE method_code = 'binance_pay'`,
    );
    const expectedVersion = baselinePublished.rows[0]!.version ?? 0;
    const auditBefore = await client.query<{ count: string }>(
      `SELECT count(*)::text AS count FROM audit_log WHERE action = 'payments.qr.publish'`,
    );
    const jobsBefore = await client.query<{ count: string }>(
      `SELECT count(*)::text AS count FROM jobs WHERE type = 'seguridad.payment_config_changed'`,
    );

    // Fetch devuelve bytes distintos al sha256 guardado → PAYMENT_QR_INVALID.
    const proofPublishBad = await issueReauthProof(client, {
      userId,
      sessionId,
      scope: "payment_qr:publish",
      now,
    });
    const badPublish = await publishPaymentQrVersion(
      {
        methodCode: "binance_pay",
        versionId: draftId,
        expectedVersion,
        reauthProofId: proofPublishBad.proofId,
      },
      {
        ...depsBase,
        fetchImpl: async () => mockResponse(pngBytes("other-bytes")),
      },
    );
    assert.equal(badPublish.ok, false);
    if (!badPublish.ok) assert.equal(badPublish.error.code, PAYMENT_QR_INVALID);
    const stillDraft = await client.query<{ status: string }>(
      `SELECT status FROM payment_qr_versions WHERE id = $1`,
      [draftId],
    );
    assert.equal(stillDraft.rows[0]!.status, "draft");
    const auditAfterBad = await client.query<{ count: string }>(
      `SELECT count(*)::text AS count FROM audit_log WHERE action = 'payments.qr.publish'`,
    );
    assert.equal(auditAfterBad.rows[0]!.count, auditBefore.rows[0]!.count);
    const jobsAfterBad = await client.query<{ count: string }>(
      `SELECT count(*)::text AS count FROM jobs WHERE type = 'seguridad.payment_config_changed'`,
    );
    assert.equal(jobsAfterBad.rows[0]!.count, jobsBefore.rows[0]!.count);
    const proofBadRow = await client.query<{ consumed_at: Date | null }>(
      `SELECT consumed_at FROM admin_reauth_proofs WHERE id = $1`,
      [proofPublishBad.proofId],
    );
    assert.equal(proofBadRow.rows[0]!.consumed_at, null);

    // Fetch válido → publica en TX con audit/job.
    const proofPublishOk = await issueReauthProof(client, {
      userId,
      sessionId,
      scope: "payment_qr:publish",
      now,
    });
    const okPublish = await publishPaymentQrVersion(
      {
        methodCode: "binance_pay",
        versionId: draftId,
        expectedVersion,
        reauthProofId: proofPublishOk.proofId,
      },
      { ...depsBase, fetchImpl: async () => mockResponse(bytes) },
    );
    assert.equal(okPublish.ok, true);
    if (!okPublish.ok) return;
    assert.equal(okPublish.data.status, "published");
    assert.equal(okPublish.data.id, draftId);
    const auditAfterOk = await client.query<{ count: string }>(
      `SELECT count(*)::text AS count FROM audit_log WHERE action = 'payments.qr.publish'`,
    );
    assert.equal(
      Number(auditAfterOk.rows[0]!.count),
      Number(auditBefore.rows[0]!.count) + 1,
    );
    const jobsAfterOk = await client.query<{ count: string }>(
      `SELECT count(*)::text AS count FROM jobs WHERE type = 'seguridad.payment_config_changed'`,
    );
    assert.equal(
      Number(jobsAfterOk.rows[0]!.count),
      Number(jobsBefore.rows[0]!.count) + 1,
    );
    const proofOkRow = await client.query<{ consumed_at: Date | null }>(
      `SELECT consumed_at FROM admin_reauth_proofs WHERE id = $1`,
      [proofPublishOk.proofId],
    );
    assert.ok(proofOkRow.rows[0]!.consumed_at !== null);

    // expectedVersion desactualizado → 409 sin escritura.
    const proofUpload2 = await issueReauthProof(client, {
      userId,
      sessionId,
      scope: "payment_qr:upload",
      now,
    });
    const attached2 = await attachPaymentQrVersion(
      {
        methodCode: "binance_pay",
        publicId: `playnexstore/payments/qr-${randomUUID()}`,
        format: "png",
        width: 512,
        height: 512,
        bytes: bytes.byteLength,
        sha256: sha256Hex(bytes),
        reauthProofId: proofUpload2.proofId,
      },
      depsBase,
    );
    assert.equal(attached2.ok, true);
    if (!attached2.ok) return;
    const proofPublishStale = await issueReauthProof(client, {
      userId,
      sessionId,
      scope: "payment_qr:publish",
      now,
    });
    const stale = await publishPaymentQrVersion(
      {
        methodCode: "binance_pay",
        versionId: attached2.data.id,
        expectedVersion: expectedVersion,
        reauthProofId: proofPublishStale.proofId,
      },
      { ...depsBase, fetchImpl: async () => mockResponse(bytes) },
    );
    assert.equal(stale.ok, false);
    if (!stale.ok) assert.equal(stale.error.code, PAYMENT_CONFIG_CONFLICT);
    const afterStale = await client.query<{ status: string }>(
      `SELECT status FROM payment_qr_versions WHERE id = $1`,
      [attached2.data.id],
    );
    assert.equal(afterStale.rows[0]!.status, "draft");
  });
});

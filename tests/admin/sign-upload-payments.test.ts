import assert from "node:assert/strict";
import { createHmac, randomBytes, randomUUID } from "node:crypto";
import { after, test } from "node:test";
import type { Pool } from "pg";
import {
  ensureSchemaOnce,
  isHappyPathAvailable,
  openHarnessPool,
  resolveTestDatabaseUrl,
} from "../../scripts/pg-test-harness.mjs";
import {
  signCloudinaryUpload,
  type CloudinaryUploadParams,
} from "../../src/lib/cloudinary/sign-upload.ts";
import {
  FORBIDDEN,
  IMAGE_UPLOAD_NOT_CONFIGURED,
  RATE_LIMITED,
  REAUTH_REQUIRED,
  UNAUTHENTICATED,
} from "../../src/lib/errors/codes.ts";
import { resetRateLimit } from "../../src/lib/rate-limit/memory-rate-limit.ts";
import { issueReauthProof } from "../../src/lib/auth/reauth.ts";
import { signPaymentQrUpload } from "../../src/features/admin/application/sign-payment-qr-upload.ts";
import { withSavepointPool } from "../helpers/pg-savepoint-pool.ts";

const ENV: NodeJS.ProcessEnv = {
  NODE_ENV: "test",
  CLOUDINARY_CLOUD_NAME: "demo-cloud",
  CLOUDINARY_API_KEY: "demo-key",
  CLOUDINARY_API_SECRET: "TOP-SECRET-API",
  CLOUDINARY_UPLOAD_FOLDER: "playnexstore",
};

test("U5.1: firmador compartido acepta payments (solo jpg,png, 5 MB) sin apiSecret", () => {
  const params: CloudinaryUploadParams = {
    folderSuffix: "payments",
    allowedFormats: "jpg,png",
    maxFileSize: 5_242_880,
    timestamp: 1_700_000_000,
  };
  const result = signCloudinaryUpload(params, ENV);
  assert.ok(result !== null);
  assert.equal(result.folder, "playnexstore/payments");
  assert.equal(result.allowedFormats, "jpg,png");
  assert.equal(result.maxFileSize, 5_242_880);
  assert.equal(result.timestamp, 1_700_000_000);
  assert.equal(result.cloudName, "demo-cloud");
  assert.equal(result.apiKey, "demo-key");
  const toSign = [
    "allowed_formats=jpg,png",
    "folder=playnexstore/payments",
    "max_file_size=5242880",
    "timestamp=1700000000",
  ].join("&");
  const expected = createHmac("sha1", "TOP-SECRET-API").update(toSign).digest("hex");
  assert.equal(result.signature, expected);
  assert.ok(!Object.keys(result).includes("apiSecret"));
  assert.ok(!JSON.stringify(result).includes("TOP-SECRET-API"));

  // Allowlist existente se conserva y un sufijo desconocido sigue null.
  const content = signCloudinaryUpload(
    { ...params, folderSuffix: "content" },
    ENV,
  );
  assert.equal(content?.folder, "playnexstore/content");
  const home = signCloudinaryUpload({ ...params, folderSuffix: "home" }, ENV);
  assert.equal(home?.folder, "playnexstore/home");
  const unknown = Reflect.apply(signCloudinaryUpload, undefined, [
    { ...params, folderSuffix: "other" },
    ENV,
  ]);
  assert.equal(unknown, null);
});

test("U5.1: signPaymentQrUpload exige admin (401/403) y proof REAUTH_REQUIRED", async () => {
  const depsBase = {
    getSessionContext: async () => null,
    getIp: async () => "203.0.113.10",
    pool: { connect: () => Promise.reject(new Error("no db")), query: () => Promise.reject(new Error("no db")) } as unknown as Pick<Pool, "connect" | "query">,
    env: ENV,
  };
  const unauth = await signPaymentQrUpload({}, depsBase);
  assert.equal(unauth.ok, false);
  if (!unauth.ok) assert.equal(unauth.error.code, UNAUTHENTICATED);

  const buyer = await signPaymentQrUpload(
    {},
    {
      ...depsBase,
      getSessionContext: async () => ({
        session: { userId: randomUUID(), role: "customer" as const },
        sessionId: randomUUID(),
      }),
    },
  );
  assert.equal(buyer.ok, false);
  if (!buyer.ok) assert.equal(buyer.error.code, FORBIDDEN);

  const adminNoProof = await signPaymentQrUpload(
    {},
    {
      ...depsBase,
      getSessionContext: async () => ({
        session: { userId: randomUUID(), role: "admin" as const },
        sessionId: randomUUID(),
      }),
    },
  );
  assert.equal(adminNoProof.ok, false);
  if (!adminNoProof.ok) assert.equal(adminNoProof.error.code, REAUTH_REQUIRED);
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
    [`qr-sign-${randomUUID()}@example.com`],
  );
  const userId = user.rows[0]!.id;
  const session = await client.query<{ id: string }>(
    `INSERT INTO sessions (user_id, token_hash, expires_at, last_seen_at)
     VALUES ($1, $2, now() + interval '1 day', now()) RETURNING id`,
    [userId, randomBytes(32)],
  );
  return { userId, sessionId: session.rows[0]!.id };
}

dbTest("U5.1: config ausente → 503 sin consumir proof; éxito consume proof, sin apiSecret; RL 10/min", async () => {
  const pool = await testPool();
  await withSavepointPool(pool, async (dbPool, client) => {
    resetRateLimit();
    const { userId, sessionId } = await seedAdmin(client);
    const now = new Date("2026-12-14T15:00:00.000Z");
    const baseDeps = {
      getSessionContext: async () => ({
        session: { userId, role: "admin" as const },
        sessionId,
      }),
      getIp: async () => "203.0.113.20",
      pool: dbPool,
      clock: { now: () => now },
    };
    const proofNoConfig = await issueReauthProof(client, {
      userId,
      sessionId,
      scope: "payment_qr:upload",
      now,
    });
    const noConfig = await signPaymentQrUpload(
      { reauthProofId: proofNoConfig.proofId },
      { ...baseDeps, env: {} },
    );
    assert.equal(noConfig.ok, false);
    if (!noConfig.ok) assert.equal(noConfig.error.code, IMAGE_UPLOAD_NOT_CONFIGURED);
    const proofRow = await client.query<{ consumed_at: Date | null }>(
      `SELECT consumed_at FROM admin_reauth_proofs WHERE id = $1`,
      [proofNoConfig.proofId],
    );
    assert.equal(proofRow.rows[0]!.consumed_at, null);

    const proofOk = await issueReauthProof(client, {
      userId,
      sessionId,
      scope: "payment_qr:upload",
      now,
    });
    const ok = await signPaymentQrUpload(
      { reauthProofId: proofOk.proofId },
      { ...baseDeps, env: ENV },
    );
    assert.equal(ok.ok, true);
    if (!ok.ok) return;
    assert.equal(ok.data.cloudName, "demo-cloud");
    assert.equal(ok.data.folder, "playnexstore/payments");
    assert.equal(ok.data.allowedFormats, "jpg,png");
    assert.equal(ok.data.maxFileSize, 5_242_880);
    assert.ok(!JSON.stringify(ok).includes("TOP-SECRET-API"));
    const consumed = await client.query<{ consumed_at: Date | null }>(
      `SELECT consumed_at FROM admin_reauth_proofs WHERE id = $1`,
      [proofOk.proofId],
    );
    assert.ok(consumed.rows[0]!.consumed_at !== null);

    // Alcance del proof: uno de upload no sirve para write/credential.
    const wrongScopeProof = await issueReauthProof(client, {
      userId,
      sessionId,
      scope: "payment_qr:publish",
      now,
    });
    const wrong = await signPaymentQrUpload(
      { reauthProofId: wrongScopeProof.proofId },
      { ...baseDeps, env: ENV },
    );
    assert.equal(wrong.ok, false);
    if (!wrong.ok) assert.equal(wrong.error.code, REAUTH_REQUIRED);

    // Límite propio 10/min: los 10 exitosos ya consumieron la ventana.
    resetRateLimit();
    for (let i = 0; i < 10; i += 1) {
      const proof = await issueReauthProof(client, {
        userId,
        sessionId,
        scope: "payment_qr:upload",
        now,
      });
      const res = await signPaymentQrUpload(
        { reauthProofId: proof.proofId },
        { ...baseDeps, env: ENV },
      );
      assert.equal(res.ok, true, `firma ${i + 1} debe pasar`);
    }
    const eleventhProof = await issueReauthProof(client, {
      userId,
      sessionId,
      scope: "payment_qr:upload",
      now,
    });
    const eleventh = await signPaymentQrUpload(
      { reauthProofId: eleventhProof.proofId },
      { ...baseDeps, env: ENV },
    );
    assert.equal(eleventh.ok, false);
    if (!eleventh.ok) {
      assert.equal(eleventh.error.code, RATE_LIMITED);
      assert.ok((eleventh.error.retryAfterSec ?? 0) >= 1);
    }
  });
});

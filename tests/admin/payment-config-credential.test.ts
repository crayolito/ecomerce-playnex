/**
 * U4 — DTO admin de configuración de pagos, matriz de fuentes/diponibilidad,
 * enmascarado y ausencia total de secretos en respuestas/audit/job.
 */
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { randomBytes, randomUUID } from "node:crypto";
import { after, test } from "node:test";
import type { Pool } from "pg";
import {
  ensureSchemaOnce,
  isHappyPathAvailable,
  openHarnessPool,
  resolveTestDatabaseUrl,
  withTestTransaction,
} from "../../scripts/pg-test-harness.mjs";
import { getPaymentConfigView } from "../../src/features/admin/application/get-payment-config-view.ts";
import { sealPaymentSecret } from "../../src/lib/crypto/payment-secret.ts";
import {
  buildPaymentConfigAlertVariables,
  paymentConfigAlertDedupKey,
  paymentConfigAlertPayloadSchema,
  type PaymentConfigAlertPayload,
} from "../../src/lib/email/payment-config-alert-contract.ts";
import {
  maskCredential,
  credentialFingerprint,
} from "../../src/features/payments/domain/credential-mask.ts";

function makeKeyring(): string {
  return Buffer.concat([Buffer.from([1]), Buffer.from([1]), randomBytes(32)]).toString("base64");
}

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

const CLOUDINARY_ENV = {
  CLOUDINARY_CLOUD_NAME: "demo-cloud",
  CLOUDINARY_API_KEY: "demo-key",
  CLOUDINARY_API_SECRET: "demo-secret",
  CLOUDINARY_UPLOAD_FOLDER: "playnex",
};

const COMPLETE_ENV = {
  ...CLOUDINARY_ENV,
  BINANCE_PAY_API_KEY: "env-api-key-123456",
  BINANCE_PAY_API_SECRET: "env-api-secret-987654",
  BINANCE_PAY_MERCHANT_ID: "env-merchant-555",
  BINANCE_PAY_WEBHOOK_PUBLIC_KEY: "env-webhook-key-777",
  BINANCE_PAY_BASE_URL: "https://bpay.binanceapi.com",
};

function withKeyring<T>(value: string | undefined, fn: () => T): T {
  const prev = process.env.PLAYNEX_DATA_KEYRING;
  if (value === undefined) delete process.env.PLAYNEX_DATA_KEYRING;
  else process.env.PLAYNEX_DATA_KEYRING = value;
  try {
    return fn();
  } finally {
    if (prev === undefined) delete process.env.PLAYNEX_DATA_KEYRING;
    else process.env.PLAYNEX_DATA_KEYRING = prev;
  }
}

async function withKeyringAsync<T>(
  value: string | undefined,
  fn: () => Promise<T>,
): Promise<T> {
  const prev = process.env.PLAYNEX_DATA_KEYRING;
  if (value === undefined) delete process.env.PLAYNEX_DATA_KEYRING;
  else process.env.PLAYNEX_DATA_KEYRING = value;
  try {
    return await fn();
  } finally {
    if (prev === undefined) delete process.env.PLAYNEX_DATA_KEYRING;
    else process.env.PLAYNEX_DATA_KEYRING = prev;
  }
}

async function seedAdmin(
  client: import("pg").PoolClient,
): Promise<string> {
  const res = await client.query<{ id: string }>(
    `INSERT INTO users (email, password_hash, role, status)
     VALUES ($1, 'x', 'admin', 'active') RETURNING id`,
    [`paycfg-view-${randomUUID()}@example.com`],
  );
  return res.rows[0]!.id;
}

async function insertQr(
  client: import("pg").PoolClient,
  methodCode: string,
  status: "draft" | "published" | "archived",
  version: number,
  userId: string,
): Promise<void> {
  const now = new Date("2026-12-14T14:00:00.000Z");
  await client.query(
    `INSERT INTO payment_qr_versions
       (method_code, version, status, public_id, format, width, height, bytes,
        sha256, created_by, created_at, published_by, published_at)
     VALUES ($1, $2, $3, $4, 'png', 512, 512, 1024, $5, $6, $7, $8, $9)`,
    [
      methodCode,
      version,
      status,
      `playnex/payments/qr-v${version}-${randomUUID()}`,
      randomBytes(32),
      userId,
      now,
      status === "published" ? userId : null,
      status === "published" ? now : null,
    ],
  );
}

dbTest("U4: view con credenciales de BD, fallback env, keyring roto y QR publicado", async () => {
  const pool = await testPool();
  const keyring = makeKeyring();
  await withTestTransaction(pool, async (client) => {
    const userId = await seedAdmin(client);
    const sentinelValues = {
      api_key: `DBKEY-${randomUUID()}`,
      api_secret: `DBSECRET-${randomUUID()}-XYZ`,
      merchant_id: `DBMERCHANT-${randomUUID()}`,
      webhook_public_key: `DBWEBHOOK-${randomUUID()}`,
      base_url: `https://db-${randomUUID().slice(0, 6)}.example.com`,
    };
    await withKeyringAsync(keyring, async () => {
      for (const [fieldKey, plain] of Object.entries(sentinelValues)) {
        const sealed = sealPaymentSecret(plain, { methodCode: "binance_pay", fieldKey });
        assert.equal(sealed.ok, true);
        if (!sealed.ok) return;
        await client.query(
          `INSERT INTO payment_method_credentials
             (method_code, field_key, value_enc, version, updated_by, updated_at)
           VALUES ('binance_pay', $1, $2, 1, $3, $4::timestamptz)`,
          [fieldKey, sealed.blob, userId, new Date("2026-12-14T13:00:00.000Z")],
        );
      }
      await client.query(`UPDATE store_settings SET support_email = $1 WHERE id = true`, [
        "soporte-view@example.com",
      ]);
    });

    // BD completa + sin env → source database, metadata y máscaras E2, sin valores.
    await withKeyringAsync(keyring, async () => {
      const view = await getPaymentConfigView({ db: client, env: {} });
      const binance = view.methods.find((m) => m.methodCode === "binance_pay")!;
      assert.equal(binance.source, "database");
      assert.equal(binance.mode, "fixed_qr");
      assert.equal(binance.available, false);
      assert.equal(view.supportEmailConfigured, true);
      assert.equal(view.cloudinaryConfigured, false);
      const byKey = Object.fromEntries(binance.fields.map((f) => [f.fieldKey, f]));
      assert.equal(byKey.api_key.configured, true);
      assert.equal(byKey.api_key.maskedHint, maskCredential(sentinelValues.api_key, { kind: "prefix", visibleChars: 4, side: "first" }));
      assert.equal(byKey.api_key.maskPolicyKind, "prefix");
      assert.equal(byKey.api_key.updatedBy, userId);
      assert.equal(byKey.api_key.updatedAt, "2026-12-14T13:00:00.000Z");
      assert.equal(byKey.api_secret.maskPolicyKind, "opaque");
      assert.equal(
        byKey.api_secret.maskedHint,
        maskCredential(sentinelValues.api_secret, { kind: "opaque" }),
      );
      for (const value of Object.values(sentinelValues)) {
        assert.ok(!JSON.stringify(view).includes(value));
      }
    });

    // BD completa + QR publicado + Cloudinary → fixed_qr disponible sin credenciales env.
    await insertQr(client, "binance_pay", "published", 1, userId);
    await withKeyringAsync(keyring, async () => {
      const view = await getPaymentConfigView({ db: client, env: CLOUDINARY_ENV });
      const binance = view.methods.find((m) => m.methodCode === "binance_pay")!;
      assert.equal(binance.available, true);
      assert.deepEqual(binance.qr, {
        status: "published",
        publishedVersion: 1,
        draftVersion: null,
      });
      assert.equal(view.cloudinaryConfigured, true);
      // qr_bob (manual_qr) sigue siempre disponible sin regresión.
      const qrBob = view.methods.find((m) => m.methodCode === "qr_bob")!;
      assert.equal(qrBob.available, true);
      assert.equal(qrBob.source, "missing");
    });

    // Con keyring roto y filas existentes → unavailable fail-closed, sin caer a env.
    await withKeyringAsync(makeBadKeyring(), async () => {
      const view = await getPaymentConfigView({ db: client, env: COMPLETE_ENV });
      const binance = view.methods.find((m) => m.methodCode === "binance_pay")!;
      assert.equal(binance.source, "unavailable");
      for (const field of binance.fields) {
        assert.equal(field.configured, true);
        assert.equal(field.maskedHint, null);
        assert.equal(field.source, "unavailable");
      }
      for (const value of Object.values(sentinelValues)) {
        assert.ok(!JSON.stringify(view).includes(value));
      }
    });
  });

  // BD incompleta (solo 1 fila) + env completo → fallback environment.
  await withTestTransaction(pool, async (client) => {
    const userId = await seedAdmin(client);
    await withKeyringAsync(keyring, async () => {
      const sealed = sealPaymentSecret("only-one-db-value", {
        methodCode: "binance_pay",
        fieldKey: "api_key",
      });
      assert.equal(sealed.ok, true);
      if (!sealed.ok) return;
      await client.query(
        `INSERT INTO payment_method_credentials
           (method_code, field_key, value_enc, version, updated_by)
         VALUES ('binance_pay', 'api_key', $1, 1, $2)`,
        [sealed.blob, userId],
      );
      const view = await getPaymentConfigView({ db: client, env: COMPLETE_ENV });
      const binance = view.methods.find((m) => m.methodCode === "binance_pay")!;
      assert.equal(binance.source, "environment");
      const apiKey = binance.fields.find((f) => f.fieldKey === "api_key")!;
      assert.equal(apiKey.source, "environment");
      assert.equal(apiKey.updatedAt, null);
      assert.equal(apiKey.updatedBy, null);
      assert.equal(
        apiKey.maskedHint,
        maskCredential("env-api-key-123456", {
          kind: "prefix",
          visibleChars: 4,
          side: "first",
        }),
      );
      assert.ok(!JSON.stringify(view).includes("env-api-key-123456"));
      assert.ok(!JSON.stringify(view).includes("only-one-db-value"));
    });
  });

  // Sin filas DB ni env → missing; QR draft no habilita disponibilidad.
  await withTestTransaction(pool, async (client) => {
    const userId = await seedAdmin(client);
    await insertQr(client, "binance_pay", "draft", 1, userId);
    await client.query(`UPDATE store_settings SET support_email = NULL WHERE id = true`);
    const view = await getPaymentConfigView({ db: client, env: CLOUDINARY_ENV });
    const binance = view.methods.find((m) => m.methodCode === "binance_pay")!;
    assert.equal(binance.source, "missing");
    assert.equal(binance.available, false);
    assert.equal(binance.qr.status, "draft");
    assert.equal(binance.qr.draftVersion, 1);
    assert.equal(view.supportEmailConfigured, false);
    for (const field of binance.fields) {
      assert.equal(field.configured, false);
      assert.equal(field.maskedHint, null);
    }
  });
});

dbTest("U4/env: vista expone binanceSapiConfigured booleano sin exponer secretos SAPI", async () => {
  const pool = await testPool();
  await withTestTransaction(pool, async (client) => {
    const sapiKey = `sapi-key-CENT-${randomUUID()}`;
    const sapiSecret = `sapi-secret-CENT-${randomUUID()}`;
    const withSapi = await getPaymentConfigView({
      db: client,
      env: {
        ...CLOUDINARY_ENV,
        BINANCE_SAPI_API_KEY: sapiKey,
        BINANCE_SAPI_API_SECRET: sapiSecret,
        BINANCE_SAPI_BASE_URL: "https://api.binance.com",
      },
    });
    assert.equal(withSapi.binanceSapiConfigured, true);
    const serialized = JSON.stringify(withSapi);
    assert.ok(!serialized.includes(sapiKey));
    assert.ok(!serialized.includes(sapiSecret));

    const withoutSapi = await getPaymentConfigView({ db: client, env: CLOUDINARY_ENV });
    assert.equal(withoutSapi.binanceSapiConfigured, false);
  });
});

function makeBadKeyring(): string {
  return Buffer.concat([Buffer.from([1]), Buffer.from([1]), randomBytes(32)]).toString("base64");
}

test("U4: contrato de alerta es estricto, dedup estable y variables nunca exponen secreto", () => {
  const auditId = randomUUID();
  assert.equal(
    paymentConfigAlertDedupKey(auditId),
    `security.payment_config_changed:${auditId}`,
  );
  const payload: PaymentConfigAlertPayload = {
    methodCode: "binance_pay",
    entityKind: "credential",
    fieldKey: "api_key",
    change: "updated",
    maskedHint: "ABCD••••••••",
    actorUserId: randomUUID(),
    at: "2026-12-14T15:00:00.000Z",
    correlationId: randomUUID(),
  };
  const parsed = paymentConfigAlertPayloadSchema.parse(payload);
  assert.deepEqual(parsed, payload);
  assert.equal(
    paymentConfigAlertPayloadSchema.safeParse({ ...payload, apiSecret: "LEAK" }).success,
    false,
  );
  assert.equal(
    paymentConfigAlertPayloadSchema.safeParse({
      ...payload,
      fieldKey: "is_enabled",
    }).success,
    false,
  );
  const vars = buildPaymentConfigAlertVariables(parsed, {
    actorLabel: "Admin Demo",
    supportUrl: "https://playnexstore.com/soporte",
  });
  assert.equal(vars.fieldLabel, "API Key");
  assert.equal(vars.maskedHint, payload.maskedHint);
  assert.equal(vars.change, "actualizada");
  assert.equal(vars.correlationId, payload.correlationId);
  assert.ok(!JSON.stringify(vars).includes("LEAK"));

  const qrPayload: PaymentConfigAlertPayload = {
    methodCode: "binance_pay",
    entityKind: "qr",
    version: 3,
    change: "published",
    sha256: "a".repeat(64),
    actorUserId: randomUUID(),
    at: "2026-12-14T15:00:00.000Z",
    correlationId: randomUUID(),
  };
  const qrVars = buildPaymentConfigAlertVariables(
    paymentConfigAlertPayloadSchema.parse(qrPayload),
    { actorLabel: "Admin", supportUrl: "https://playnexstore.com/soporte" },
  );
  assert.equal(qrVars.version, "v3");
  assert.equal(qrVars.sha256Short, "aaaaaaaa");
  assert.equal(qrVars.change, "publicada");
  assert.equal(qrVars.maskedHint, "");
  assert.equal(credentialFingerprint("value"), credentialFingerprint("value"));
});


test("U4: descifrador es server-only y ningún componente cliente importa payment-secret", () => {
  const src = readFileSync("src/lib/crypto/payment-secret.ts", "utf8");
  assert.match(src, /^import "server-only";/m);
  function walk(dir: string): string[] {
    const out: string[] = [];
    for (const name of readdirSync(dir)) {
      const full = join(dir, name);
      if (statSync(full).isDirectory()) out.push(...walk(full));
      else if (/\.(ts|tsx|js|jsx|mjs)$/.test(name)) out.push(full);
    }
    return out;
  }
  for (const file of [...walk("src/components"), ...walk("src/app")]) {
    const code = readFileSync(file, "utf8");
    const isClient = /^["']use client["']/m.test(code);
    if (!isClient) continue;
    assert.doesNotMatch(code, /payment-secret/, `${file} cliente importa payment-secret`);
  }
});

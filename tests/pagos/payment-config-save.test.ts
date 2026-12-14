/**
 * U4.4 — integración BD real de guardado de credenciales, auditoría, outbox,
 * conflicto de versión, fail-closed y rollback total.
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
import {
  PAYMENT_ALERT_NOT_CONFIGURED,
  PAYMENT_CONFIG_CONFLICT,
  PAYMENT_CONFIG_UNAVAILABLE,
  PAYMENT_CREDENTIAL_INVALID,
  REAUTH_REQUIRED,
  VALIDATION_FAILED,
} from "../../src/lib/errors/codes.ts";
import { clearPaymentCredentialsCache } from "../../src/features/payments/application/payment-credentials-cache.ts";
import { issueReauthProof } from "../../src/lib/auth/reauth.ts";
import { resetRateLimit } from "../../src/lib/rate-limit/memory-rate-limit.ts";
import { savePaymentCredential } from "../../src/features/admin/application/save-payment-credential.ts";
import { getPaymentConfigView } from "../../src/features/admin/application/get-payment-config-view.ts";
import { resolveBinancePayCredentials } from "../../src/features/payments/application/resolve-payment-credentials.ts";
import { paymentConfigAlertPayloadSchema } from "../../src/lib/email/payment-config-alert-contract.ts";
import { openPaymentSecret } from "../../src/lib/crypto/payment-secret.ts";

function makeKeyring(): string {
  return Buffer.concat([
    Buffer.from([1]),
    Buffer.from([1]),
    randomBytes(32),
  ]).toString("base64");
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

const NOW = new Date("2026-12-14T15:00:00.000Z");
const clock = { now: () => NOW };

async function withEnvAsync<T>(
  vars: Record<string, string | undefined>,
  fn: () => Promise<T>,
): Promise<T> {
  const prev: Record<string, string | undefined> = {};
  for (const key of Object.keys(vars)) {
    prev[key] = process.env[key];
    if (vars[key] === undefined) delete process.env[key];
    else process.env[key] = vars[key];
  }
  try {
    return await fn();
  } finally {
    for (const key of Object.keys(vars)) {
      if (prev[key] === undefined) delete process.env[key];
      else process.env[key] = prev[key];
    }
    clearPaymentCredentialsCache();
  }
}

async function seedAdmin(pool: Pool): Promise<{ userId: string; sessionId: string }> {
  const user = await pool.query<{ id: string }>(
    `INSERT INTO users (email, password_hash, role, status)
     VALUES ($1, 'x', 'admin', 'active') RETURNING id`,
    [`paycfg-${randomUUID()}@example.com`],
  );
  const userId = user.rows[0]!.id;
  const session = await pool.query<{ id: string }>(
    `INSERT INTO sessions (user_id, token_hash, expires_at, last_seen_at)
     VALUES ($1, $2, now() + interval '1 day', now()) RETURNING id`,
    [userId, randomBytes(32)],
  );
  return { userId, sessionId: session.rows[0]!.id };
}

async function resetData(pool: Pool): Promise<void> {
  await pool.query(`DELETE FROM jobs WHERE type = 'seguridad.payment_config_changed'`);
  await pool.query(`DELETE FROM payment_method_credentials WHERE method_code = 'binance_pay'`);
}

async function cleanup(pool: Pool, _userId: string, sessionId: string): Promise<void> {
  // audit_log es append-only y referencia al usuario; no se borra el usuario.
  await pool.query(`DELETE FROM sessions WHERE id = $1`, [sessionId]);
  await resetData(pool);
}

async function withSupportEmail<T>(
  pool: Pool,
  value: string | null,
  fn: () => Promise<T>,
): Promise<T> {
  const before = await pool.query<{ support_email: string | null }>(
    `SELECT support_email::text AS support_email FROM store_settings WHERE id = true LIMIT 1`,
  );
  const original = before.rows[0]?.support_email ?? null;
  await pool.query(
    `UPDATE store_settings SET support_email = $1 WHERE id = true`,
    [value],
  );
  try {
    return await fn();
  } finally {
    await pool.query(
      `UPDATE store_settings SET support_email = $1 WHERE id = true`,
      [original],
    );
  }
}

function makeDeps(pool: Pool, userId: string, sessionId: string) {
  const events: Array<Record<string, unknown>> = [];
  const invalidated: string[] = [];
  return {
    deps: {
      getSessionContext: async () => ({
        session: { userId, role: "admin" as const },
        sessionId,
      }),
      getIp: async () => "203.0.113.20",
      pool,
      clock,
      securitySink: (event: Record<string, unknown>) => events.push(event),
      invalidate: (methodCode: string) => invalidated.push(methodCode),
    },
    events,
    invalidated,
  };
}

async function newProof(
  pool: Pool,
  userId: string,
  sessionId: string,
): Promise<string> {
  const proof = await issueReauthProof(pool, {
    userId,
    sessionId,
    scope: "payment_credential:write",
    now: NOW,
  });
  return proof.proofId;
}

dbTest("U4: alta y update con cifrado, máscaras, audit y job; view sin secretos", async () => {
  const pool = await testPool();
  const { userId, sessionId } = await seedAdmin(pool);
  const keyring = makeKeyring();
  try {
    await resetData(pool);
    resetRateLimit();
    await withSupportEmail(pool, "soporte@example.com", async () => {
      await withEnvAsync({ PLAYNEX_DATA_KEYRING: keyring }, async () => {
        const { deps, events, invalidated } = makeDeps(pool, userId, sessionId);
        const sentinel = `BNB-CENT-${randomUUID()}abcd`;
        const proof1 = await newProof(pool, userId, sessionId);
        const created = await savePaymentCredential(
          {
            methodCode: "binance_pay",
            fieldKey: "api_key",
            value: sentinel,
            expectedVersion: 0,
            reauthProofId: proof1,
          },
          deps,
        );
        assert.equal(created.ok, true);
        if (!created.ok) return;
        assert.equal(created.data.configured, true);
        assert.equal(created.data.version, 1);
        assert.equal(created.data.source, "database");
        assert.equal(created.data.updatedBy, userId);
        assert.equal(created.data.updatedAt, NOW.toISOString());
        assert.equal(created.data.maskedHint.slice(0, 4), sentinel.slice(0, 4));
        assert.equal(created.data.maskedHint.length, sentinel.length);
        assert.ok(created.data.maskedHint.includes("•"));
        assert.ok(!JSON.stringify(created).includes(sentinel));
        assert.deepEqual(invalidated, ["binance_pay"]);

        // value_enc descifra con keyring y no contiene centinela en claro.
        const stored = await pool.query<{ value_enc: Buffer; version: number }>(
          `SELECT value_enc, version FROM payment_method_credentials
            WHERE method_code='binance_pay' AND field_key='api_key'`,
        );
        assert.equal(stored.rows[0]!.version, 1);
        assert.ok(!stored.rows[0]!.value_enc.includes(Buffer.from(sentinel)));
        const opened = openPaymentSecret(stored.rows[0]!.value_enc, {
          methodCode: "binance_pay",
          fieldKey: "api_key",
        });
        assert.deepEqual(opened, { ok: true, value: sentinel });

        // Proof consumido y audit/job en la misma TX.
        const proofRow = await pool.query<{ consumed_at: Date | null }>(
          `SELECT consumed_at FROM admin_reauth_proofs WHERE id = $1`,
          [proof1],
        );
        assert.ok(proofRow.rows[0]!.consumed_at !== null);
        const audit = await pool.query<{
          id: string;
          before: Record<string, unknown>;
          after: Record<string, unknown>;
          entity_id: string;
        }>(
          `SELECT id::text AS id, before, after, entity_id
             FROM audit_log WHERE action='payments.credential.update' ORDER BY audit_log.id DESC LIMIT 1`,
        );
        const auditRow = audit.rows[0]!;
        assert.equal(auditRow.before.configured, false);
        assert.equal(auditRow.before.maskedHint, null);
        assert.equal(auditRow.after.configured, true);
        assert.equal(auditRow.after.maskedHint, created.data.maskedHint);
        assert.equal(auditRow.after.version, 1);
        assert.ok(!JSON.stringify(auditRow).includes(sentinel));
        const job = await pool.query<{
          queue: string;
          payload: unknown;
          dedup_key: string;
        }>(
          `SELECT queue, payload, dedup_key FROM jobs WHERE type='seguridad.payment_config_changed'`,
        );
        assert.equal(job.rows.length, 1);
        assert.equal(job.rows[0]!.queue, "email");
        assert.equal(
          job.rows[0]!.dedup_key,
          `security.payment_config_changed:${auditRow.id}`,
        );
        const payload = paymentConfigAlertPayloadSchema.parse(job.rows[0]!.payload);
        assert.equal(payload.entityKind, "credential");
        assert.ok(!JSON.stringify(job.rows[0]!.payload).includes(sentinel));
        assert.ok(!JSON.stringify(events).includes(sentinel));

        // Update incrementa versión y before usa el valor anterior enmascarado.
        const proof2 = await newProof(pool, userId, sessionId);
        const updated = await savePaymentCredential(
          {
            methodCode: "binance_pay",
            fieldKey: "api_key",
            value: `BNB-CENT-${randomUUID()}wxyz`,
            expectedVersion: 1,
            reauthProofId: proof2,
          },
          deps,
        );
        assert.equal(updated.ok, true);
        if (!updated.ok) return;
        assert.equal(updated.data.version, 2);
        const lastAudit = await pool.query<{ before: Record<string, unknown>; after: Record<string, unknown> }>(
          `SELECT before, after FROM audit_log WHERE action='payments.credential.update' ORDER BY id DESC LIMIT 1`,
        );
        assert.equal(lastAudit.rows[0]!.before.configured, true);
        assert.equal(lastAudit.rows[0]!.before.maskedHint, created.data.maskedHint);
        assert.equal(lastAudit.rows[0]!.before.version, 1);
        assert.equal(lastAudit.rows[0]!.after.version, 2);
        const jobs = await pool.query(`SELECT 1 FROM jobs WHERE type='seguridad.payment_config_changed'`);
        assert.equal(jobs.rows.length, 2);

        // Campo opaque (api_secret): solo "configurada · huella <8hex>", sin chars del valor.
        const secret = `SECRET-${randomUUID()}-PEM`;
        const proof3 = await newProof(pool, userId, sessionId);
        const opaque = await savePaymentCredential(
          {
            methodCode: "binance_pay",
            fieldKey: "api_secret",
            value: secret,
            expectedVersion: 0,
            reauthProofId: proof3,
          },
          deps,
        );
        assert.equal(opaque.ok, true);
        if (!opaque.ok) return;
        assert.match(opaque.data.maskedHint, /^configurada · huella [0-9a-f]{8}$/);
        assert.ok(!opaque.data.maskedHint.includes("SECRET"));
        const opaqueAudit = await pool.query<{ after: Record<string, unknown> }>(
          `SELECT after FROM audit_log WHERE action='payments.credential.update' ORDER BY id DESC LIMIT 1`,
        );
        assert.equal(opaqueAudit.rows[0]!.after.maskedHint, opaque.data.maskedHint);

        // Completar juego de 5 credenciales: la view recién pasa a source database.
        for (const [fieldKey, value] of [
          ["merchant_id", `MERCH-${randomUUID()}`],
          ["webhook_public_key", `WEBHOOK-${randomUUID()}`],
          ["base_url", "https://bpay.binanceapi.com"],
        ] as const) {
          const res = await savePaymentCredential(
            {
              methodCode: "binance_pay",
              fieldKey,
              value,
              expectedVersion: 0,
              reauthProofId: await newProof(pool, userId, sessionId),
            },
            deps,
          );
          assert.equal(res.ok, true);
        }

        // View: source database, metadata visible, sin valores completos.
        const view = await getPaymentConfigView({
          db: pool,
          env: {},
          openSecret: openPaymentSecret,
        });
        const binance = view.methods.find((m) => m.methodCode === "binance_pay")!;
        assert.equal(binance.source, "database");
        assert.equal(binance.fields.length, 5);
        const apiKeyField = binance.fields.find((f) => f.fieldKey === "api_key")!;
        assert.equal(apiKeyField.configured, true);
        assert.equal(apiKeyField.maskedHint, updated.data.maskedHint);
        assert.equal(apiKeyField.updatedBy, userId);
        assert.equal(apiKeyField.updatedAt, NOW.toISOString());
        assert.ok(apiKeyField.updatedAt !== null);
        assert.ok(!JSON.stringify(view).includes(sentinel));
        assert.ok(!JSON.stringify(view).includes(secret));
        assert.equal(view.supportEmailConfigured, true);

        // Juego completo guardado → checkout resuelve DB e ignora env aunque esté completo.
        const resolved = await resolveBinancePayCredentials({
          db: pool,
          env: {
            BINANCE_PAY_API_KEY: "env-key-should-be-ignored",
            BINANCE_PAY_API_SECRET: "env-secret-should-be-ignored",
            BINANCE_PAY_MERCHANT_ID: "env-merchant-should-be-ignored",
            BINANCE_PAY_WEBHOOK_PUBLIC_KEY: "env-webhook-should-be-ignored",
            BINANCE_PAY_BASE_URL: "https://env.example.com",
          },
        });
        assert.equal(resolved.source, "database");
        assert.ok(resolved.values !== null);
        assert.match(resolved.values!.apiKey, /^BNB-CENT-/);
        assert.notEqual(resolved.values!.apiKey, "env-key-should-be-ignored");
        assert.ok(!JSON.stringify(resolved).includes("env-secret-should-be-ignored"));
      });
    });
  } finally {
    await cleanup(pool, userId, sessionId);
  }
});

dbTest("U4: conflicto 409 sin escritura y proof no consumido; validaciones y proof obligatorio", async () => {
  const pool = await testPool();
  const { userId, sessionId } = await seedAdmin(pool);
  const keyring = makeKeyring();
  try {
    await resetData(pool);
    resetRateLimit();
    await withSupportEmail(pool, "soporte@example.com", async () => {
      await withEnvAsync({ PLAYNEX_DATA_KEYRING: keyring }, async () => {
        const { deps } = makeDeps(pool, userId, sessionId);

        const missingProof = await savePaymentCredential(
          {
            methodCode: "binance_pay",
            fieldKey: "merchant_id",
            value: "m-1",
            expectedVersion: 0,
          },
          deps,
        );
        assert.equal(missingProof.ok, false);
        if (!missingProof.ok) assert.equal(missingProof.error.code, REAUTH_REQUIRED);

        const extraField = await savePaymentCredential(
          {
            methodCode: "binance_pay",
            fieldKey: "merchant_id",
            value: "m-1",
            expectedVersion: 0,
            reauthProofId: await newProof(pool, userId, sessionId),
            is_enabled: false,
          },
          deps,
        );
        assert.equal(extraField.ok, false);
        if (!extraField.ok) assert.equal(extraField.error.code, VALIDATION_FAILED);

        const badField = await savePaymentCredential(
          {
            methodCode: "binance_pay",
            fieldKey: "not_allowed",
            value: "x",
            expectedVersion: 0,
            reauthProofId: await newProof(pool, userId, sessionId),
          },
          deps,
        );
        assert.equal(badField.ok, false);
        if (!badField.ok) assert.equal(badField.error.code, PAYMENT_CREDENTIAL_INVALID);

        const badUrl = await savePaymentCredential(
          {
            methodCode: "binance_pay",
            fieldKey: "base_url",
            value: "http://insecure.example",
            expectedVersion: 0,
            reauthProofId: await newProof(pool, userId, sessionId),
          },
          deps,
        );
        assert.equal(badUrl.ok, false);
        if (!badUrl.ok) assert.equal(badUrl.error.code, PAYMENT_CREDENTIAL_INVALID);

        // Alta inicial
        const ok = await savePaymentCredential(
          {
            methodCode: "binance_pay",
            fieldKey: "merchant_id",
            value: "merchant-1",
            expectedVersion: 0,
            reauthProofId: await newProof(pool, userId, sessionId),
          },
          deps,
        );
        assert.equal(ok.ok, true);

        // Conflicto: expectedVersion desactualizado → 409 sin escritura ni audit/job nuevo.
        const beforeAudit = await pool.query<{ count: string }>(
          `SELECT count(*)::text AS count FROM audit_log WHERE action='payments.credential.update'`,
        );
        const proof = await newProof(pool, userId, sessionId);
        const conflict = await savePaymentCredential(
          {
            methodCode: "binance_pay",
            fieldKey: "merchant_id",
            value: "merchant-2",
            expectedVersion: 7,
            reauthProofId: proof,
          },
          deps,
        );
        assert.equal(conflict.ok, false);
        if (!conflict.ok) assert.equal(conflict.error.code, PAYMENT_CONFIG_CONFLICT);
        const afterAudit = await pool.query<{ count: string }>(
          `SELECT count(*)::text AS count FROM audit_log WHERE action='payments.credential.update'`,
        );
        assert.equal(afterAudit.rows[0]!.count, beforeAudit.rows[0]!.count);
        const proofRow = await pool.query<{ consumed_at: Date | null }>(
          `SELECT consumed_at FROM admin_reauth_proofs WHERE id = $1`,
          [proof],
        );
        assert.equal(proofRow.rows[0]!.consumed_at, null);
        const stored = await pool.query<{ version: number; value_enc: Buffer }>(
          `SELECT version, value_enc FROM payment_method_credentials
            WHERE method_code='binance_pay' AND field_key='merchant_id'`,
        );
        assert.equal(stored.rows[0]!.version, 1);
        assert.deepEqual(
          openPaymentSecret(stored.rows[0]!.value_enc, {
            methodCode: "binance_pay",
            fieldKey: "merchant_id",
          }),
          { ok: true, value: "merchant-1" },
        );
      });
    });
  } finally {
    await cleanup(pool, userId, sessionId);
  }
});

dbTest("U4: sin support_email, keyring ausente/corrupto y fallo de audit/job → rollback total", async () => {
  const pool = await testPool();
  const { userId, sessionId } = await seedAdmin(pool);
  const keyring = makeKeyring();
  try {
    await resetData(pool);
    resetRateLimit();
    await withEnvAsync({ PLAYNEX_DATA_KEYRING: keyring }, async () => {
      // Sin support_email → 503 y cero escritura/audit/job; proof no consumido.
      await withSupportEmail(pool, null, async () => {
        const { deps } = makeDeps(pool, userId, sessionId);
        const proof = await newProof(pool, userId, sessionId);
        const res = await savePaymentCredential(
          {
            methodCode: "binance_pay",
            fieldKey: "api_key",
            value: "value-without-support",
            expectedVersion: 0,
            reauthProofId: proof,
          },
          deps,
        );
        assert.equal(res.ok, false);
        if (!res.ok) assert.equal(res.error.code, PAYMENT_ALERT_NOT_CONFIGURED);
        const creds = await pool.query(`SELECT 1 FROM payment_method_credentials`);
        assert.equal(creds.rows.length, 0);
        const jobs = await pool.query(`SELECT 1 FROM jobs WHERE type='seguridad.payment_config_changed'`);
        assert.equal(jobs.rows.length, 0);
        const proofRow = await pool.query<{ consumed_at: Date | null }>(
          `SELECT consumed_at FROM admin_reauth_proofs WHERE id = $1`,
          [proof],
        );
        assert.equal(proofRow.rows[0]!.consumed_at, null);
      });

      await withSupportEmail(pool, "soporte@example.com", async () => {
        const { deps } = makeDeps(pool, userId, sessionId);

        // Keyring ausente → PAYMENT_CONFIG_UNAVAILABLE, cero filas/audit/job.
        const proofMissingKey = await newProof(pool, userId, sessionId);
        const missingKey = await withEnvAsync({ PLAYNEX_DATA_KEYRING: undefined }, () =>
          savePaymentCredential(
            {
              methodCode: "binance_pay",
              fieldKey: "api_key",
              value: "no-keyring",
              expectedVersion: 0,
              reauthProofId: proofMissingKey,
            },
            deps,
          ),
        );
        assert.equal(missingKey.ok, false);
        if (!missingKey.ok) assert.equal(missingKey.error.code, PAYMENT_CONFIG_UNAVAILABLE);
        const credsAfterMissing = await pool.query(`SELECT 1 FROM payment_method_credentials`);
        assert.equal(credsAfterMissing.rows.length, 0);
        const jobsAfterMissing = await pool.query(
          `SELECT 1 FROM jobs WHERE type='seguridad.payment_config_changed'`,
        );
        assert.equal(jobsAfterMissing.rows.length, 0);

        // Guardar inicial correcto para probar rollback de update.
        const created = await savePaymentCredential(
          {
            methodCode: "binance_pay",
            fieldKey: "api_key",
            value: "initial-secret-value",
            expectedVersion: 0,
            reauthProofId: await newProof(pool, userId, sessionId),
          },
          deps,
        );
        assert.equal(created.ok, true);
        const initialRow = await pool.query<{ value_enc: Buffer; version: number }>(
          `SELECT value_enc, version FROM payment_method_credentials
            WHERE method_code='binance_pay' AND field_key='api_key'`,
        );
        const initialHex = initialRow.rows[0]!.value_enc.toString("hex");

        // Trigger temporal que hace fallar audit_log para esta action.
        await pool.query(`
          CREATE OR REPLACE FUNCTION test_fail_payment_audit() RETURNS trigger LANGUAGE plpgsql AS $$
          BEGIN
            IF NEW.action = 'payments.credential.update' THEN
              RAISE EXCEPTION 'audit test failure';
            END IF;
            RETURN NEW;
          END; $$;
          CREATE TRIGGER test_fail_payment_audit_trg
          BEFORE INSERT ON audit_log
          FOR EACH ROW EXECUTE FUNCTION test_fail_payment_audit();
        `);
        try {
          const auditFail = await savePaymentCredential(
            {
              methodCode: "binance_pay",
              fieldKey: "api_key",
              value: "should-not-persist",
              expectedVersion: 1,
              reauthProofId: await newProof(pool, userId, sessionId),
            },
            deps,
          );
          assert.equal(auditFail.ok, false);
          if (!auditFail.ok) assert.equal(auditFail.error.code, PAYMENT_CONFIG_UNAVAILABLE);
        } finally {
          await pool.query(
            `DROP TRIGGER IF EXISTS test_fail_payment_audit_trg ON audit_log;
             DROP FUNCTION IF EXISTS test_fail_payment_audit();`,
          );
        }
        const afterAuditFail = await pool.query<{ value_enc: Buffer; version: number }>(
          `SELECT value_enc, version FROM payment_method_credentials
            WHERE method_code='binance_pay' AND field_key='api_key'`,
        );
        assert.equal(afterAuditFail.rows[0]!.version, 1);
        assert.equal(afterAuditFail.rows[0]!.value_enc.toString("hex"), initialHex);
        const jobsAfterAuditFail = await pool.query(
          `SELECT 1 FROM jobs WHERE type='seguridad.payment_config_changed'`,
        );
        assert.equal(jobsAfterAuditFail.rows.length, 1);

        // Trigger temporal que hace fallar jobs → rollback total.
        await pool.query(`
          CREATE OR REPLACE FUNCTION test_fail_payment_job() RETURNS trigger LANGUAGE plpgsql AS $$
          BEGIN
            IF NEW.type = 'seguridad.payment_config_changed' THEN
              RAISE EXCEPTION 'job test failure';
            END IF;
            RETURN NEW;
          END; $$;
          CREATE TRIGGER test_fail_payment_job_trg
          BEFORE INSERT ON jobs
          FOR EACH ROW EXECUTE FUNCTION test_fail_payment_job();
        `);
        try {
          const jobFail = await savePaymentCredential(
            {
              methodCode: "binance_pay",
              fieldKey: "api_key",
              value: "should-not-persist-2",
              expectedVersion: 1,
              reauthProofId: await newProof(pool, userId, sessionId),
            },
            deps,
          );
          assert.equal(jobFail.ok, false);
          if (!jobFail.ok) assert.equal(jobFail.error.code, PAYMENT_CONFIG_UNAVAILABLE);
        } finally {
          await pool.query(
            `DROP TRIGGER IF EXISTS test_fail_payment_job_trg ON jobs;
             DROP FUNCTION IF EXISTS test_fail_payment_job();`,
          );
        }
        const afterJobFail = await pool.query<{ value_enc: Buffer; version: number }>(
          `SELECT value_enc, version FROM payment_method_credentials
            WHERE method_code='binance_pay' AND field_key='api_key'`,
        );
        assert.equal(afterJobFail.rows[0]!.version, 1);
        assert.equal(afterJobFail.rows[0]!.value_enc.toString("hex"), initialHex);
      });
    });
  } finally {
    await cleanup(pool, userId, sessionId);
  }
});

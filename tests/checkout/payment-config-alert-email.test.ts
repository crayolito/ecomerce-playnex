import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { after, test } from "node:test";
import type { Pool, PoolClient } from "pg";
import {
  ensureSchemaOnce,
  isHappyPathAvailable,
  openHarnessPool,
  resolveTestDatabaseUrl,
} from "../../scripts/pg-test-harness.mjs";
import { issueReauthProof } from "../../src/lib/auth/reauth.ts";
import { resetRateLimit } from "../../src/lib/rate-limit/memory-rate-limit.ts";
import { clearPaymentCredentialsCache } from "../../src/features/payments/application/payment-credentials-cache.ts";
import { openPaymentSecret } from "../../src/lib/crypto/payment-secret.ts";
import { savePaymentCredential } from "../../src/features/admin/application/save-payment-credential.ts";
import { runEmailTick } from "../../src/features/checkout/lib/email/email-tick.ts";
import { sendPaymentConfigAlertEmailJob } from "../../src/features/checkout/lib/email/payment-config-alert-email.ts";
import {
  createGmailSmtpEmailAdapter,
  type SmtpTransport,
  type TransactionalEmailPort,
} from "../../src/features/checkout/lib/email/transactional-email.ts";
import type { EffectiveEmailTemplate } from "../../src/lib/email/template-store.ts";
import { defaultTemplateFor } from "../../src/lib/email/defaults.ts";
import { allowlistFor } from "../../src/lib/email/events.ts";
import { renderEmail } from "../../src/lib/email/render.ts";
import type { EmailEventId } from "../../src/lib/email/types.ts";
import { withSavepointPool } from "../helpers/pg-savepoint-pool.ts";
import { isolateEmailQueue } from "./email-queue-isolation.ts";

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
const SMTP_ENV: NodeJS.ProcessEnv = {
  NODE_ENV: "test",
  SMTP_HOST: "smtp.test.local",
  SMTP_USER: "no-reply@playnexstore.com",
  SMTP_PASS: "secreto-smtp",
  SMTP_FROM: "pedidos@playnexstore.com",
  SMTP_FROM_NAME: "PlayNexStore",
  SMTP_REPLY_TO: "soporte@playnexstore.com",
  NEXT_PUBLIC_APP_URL: "https://playnexstore.com",
};

function makeKeyring(): string {
  return Buffer.concat([
    Buffer.from([1]),
    Buffer.from([1]),
    randomBytes(32),
  ]).toString("base64");
}

function defaultTemplate(id: EmailEventId): EffectiveEmailTemplate {
  const fallback = defaultTemplateFor(id);
  return {
    subject: fallback.subject,
    bodyText: fallback.bodyText,
    bodyHtml: "",
    variablesSchema: allowlistFor(id),
    source: "default",
    version: 0,
  };
}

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

async function seedAdmin(
  client: PoolClient,
): Promise<{ userId: string; sessionId: string; email: string; fullName: string }> {
  const email = `alert-admin-${randomUUID()}@example.com`;
  const fullName = "Admin Seguridad";
  const user = await client.query<{ id: string }>(
    `INSERT INTO users (email, password_hash, role, status, full_name)
     VALUES ($1, 'x', 'admin', 'active', $2) RETURNING id`,
    [email, fullName],
  );
  const userId = user.rows[0]!.id;
  const session = await client.query<{ id: string }>(
    `INSERT INTO sessions (user_id, token_hash, expires_at, last_seen_at)
     VALUES ($1, $2, now() + interval '1 day', now()) RETURNING id`,
    [userId, randomBytes(32)],
  );
  return { userId, sessionId: session.rows[0]!.id, email, fullName };
}

async function enqueueCredentialAlert(
  dbPool: Pick<Pool, "connect" | "query">,
  client: PoolClient,
  input: { userId: string; sessionId: string; value: string },
): Promise<string> {
  const deps = {
    getSessionContext: async () => ({
      session: { userId: input.userId, role: "admin" as const },
      sessionId: input.sessionId,
    }),
    getIp: async () => "203.0.113.30",
    pool: dbPool,
    clock: { now: () => NOW },
    securitySink: () => undefined,
    invalidate: () => undefined,
  };
  const proof = await issueReauthProof(client, {
    userId: input.userId,
    sessionId: input.sessionId,
    scope: "payment_credential:write",
    now: NOW,
  });
  const current = await client.query<{ version: number }>(
    `SELECT version FROM payment_method_credentials
      WHERE method_code = 'binance_pay' AND field_key = 'api_key'`,
  );
  const saved = await savePaymentCredential(
    {
      methodCode: "binance_pay",
      fieldKey: "api_key",
      value: input.value,
      expectedVersion: current.rows[0]?.version ?? 0,
      reauthProofId: proof.proofId,
    },
    deps,
  );
  if (!saved.ok) throw new Error(saved.error.code);
  const job = await client.query<{ id: string }>(
    `SELECT id FROM jobs WHERE type = 'seguridad.payment_config_changed' ORDER BY id DESC LIMIT 1`,
  );
  return job.rows[0]!.id;
}

dbTest("U6.3: job de U4 enviado por runEmailTick al support_email vigente, cuerpo enmascarado sin centinela", async () => {
  const pool = await testPool();
  await withEnvAsync(
    {
      PLAYNEX_DATA_KEYRING: makeKeyring(),
      NEXT_PUBLIC_APP_URL: "https://playnexstore.com",
    },
    async () => {
      await withSavepointPool(pool, async (dbPool, client) => {
        resetRateLimit();
        await isolateEmailQueue(client);
        const admin = await seedAdmin(client);
        await client.query(
          `UPDATE store_settings SET support_email = $1 WHERE id = true`,
          ["alertas-vigente@example.com"],
        );
        const sentinel = `BNB-CENT-${randomUUID()}abcd`;
        await client.query(
          `UPDATE store_settings SET support_email = $1 WHERE id = true`,
          ["original@example.com"],
        );
        // El productor requiere support_email; se encola con uno y se cambia
        // antes del envío para verificar que el worker lee el vigente.
        await client.query(
          `UPDATE store_settings SET support_email = $1 WHERE id = true`,
          ["alertas-encolado@example.com"],
        );
        const jobId = await enqueueCredentialAlert(dbPool, client, {
          userId: admin.userId,
          sessionId: admin.sessionId,
          value: sentinel,
        });
        await client.query(
          `UPDATE store_settings SET support_email = $1 WHERE id = true`,
          ["alertas-vigente@example.com"],
        );

        const smtpSent: Array<{ to: string; subject: string; text: string; html?: string }> = [];
        const transport: SmtpTransport = {
          async sendMail(input) {
            smtpSent.push(input);
            return { messageId: "<alert-1@playnexstore.com>" };
          },
        };
        const emailPort = createGmailSmtpEmailAdapter({
          env: SMTP_ENV,
          transport,
          resolveTemplate: async (id) => defaultTemplate(id),
          renderEmail,
        });

        const tick = await runEmailTick({
          db: client,
          emailPort,
          workerId: "test",
          now: NOW,
        });
        assert.equal(tick.claimed, 1);
        assert.equal(tick.sent, 1);
        assert.equal(smtpSent.length, 1);
        const mail = smtpSent[0]!;
        assert.equal(mail.to, "alertas-vigente@example.com");
        assert.match(mail.subject, /seguridad/i);
        for (const expected of [
          "Binance Pay",
          "API Key",
          "creada",
          admin.fullName,
          sentinel.slice(0, 4),
          "https://playnexstore.com/soporte",
          "Si no reconoces este cambio",
        ]) {
          assert.ok(mail.text.includes(expected), `texto debe incluir ${expected}`);
          assert.ok(mail.html?.includes(expected), `html debe incluir ${expected}`);
        }
        assert.ok(mail.text.includes("•"));
        assert.ok(!mail.text.includes(sentinel), "sin centinela en texto");
        assert.ok(!mail.html?.includes(sentinel), "sin centinela en HTML");
        assert.ok(!JSON.stringify(smtpSent).includes("secreto-smtp"));

        const job = await client.query<{ status: string; attempts: number }>(
          `SELECT status, attempts FROM jobs WHERE id = $1`,
          [jobId],
        );
        assert.equal(job.rows[0]!.status, "done");
        assert.equal(job.rows[0]!.attempts, 1);

        // El payload del job tampoco expone el centinela.
        const payload = await client.query<{ payload: unknown }>(
          `SELECT payload FROM jobs WHERE id = $1`,
          [jobId],
        );
        assert.ok(!JSON.stringify(payload.rows[0]!.payload).includes(sentinel));
        assert.equal(smtpSent[0]!.html?.includes("<script"), false);

        // Override de plantilla activa: el mismo worker usa el texto custom.
        const customSent: Array<{ subject: string; text: string }> = [];
        const customPort: TransactionalEmailPort = createGmailSmtpEmailAdapter({
          env: SMTP_ENV,
          transport: {
            async sendMail(input) {
              customSent.push(input);
              return { messageId: "<alert-custom@playnexstore.com>" };
            },
          },
          resolveTemplate: async () => ({
            subject: "Cambio custom {{methodLabel}}",
            bodyText:
              "Custom {{methodLabel}} {{change}} {{maskedHint}} {{actorLabel}} {{correlationId}} {{supportUrl}}",
            bodyHtml: "",
            variablesSchema: allowlistFor("seguridad.payment_config_changed"),
            source: "custom",
            version: 3,
          }),
          renderEmail,
        });
        const job2 = await enqueueCredentialAlert(dbPool, client, {
          userId: admin.userId,
          sessionId: admin.sessionId,
          value: `BNB-CENT-${randomUUID()}`,
        });
        const tick2 = await runEmailTick({
          db: client,
          emailPort: customPort,
          workerId: "test",
          now: NOW,
        });
        assert.equal(tick2.sent, 1);
        assert.match(customSent[0]!.subject, /^Cambio custom Binance Pay$/);
        assert.match(customSent[0]!.text, /Custom Binance Pay actualizada/);
        const job2Row = await client.query<{ status: string }>(
          `SELECT status FROM jobs WHERE id = $1`,
          [job2],
        );
        assert.equal(job2Row.rows[0]!.status, "done");
      });
    },
  );
});

dbTest("U6.3: fallo SMTP deja job reintentable sin tocar credencial ni QR", async () => {
  const pool = await testPool();
  await withEnvAsync(
    { PLAYNEX_DATA_KEYRING: makeKeyring() },
    async () => {
      await withSavepointPool(pool, async (dbPool, client) => {
        resetRateLimit();
        await isolateEmailQueue(client);
        const admin = await seedAdmin(client);
        await client.query(
          `UPDATE store_settings SET support_email = $1 WHERE id = true`,
          ["alertas@example.com"],
        );
        const sentinel = `BNB-CENT-${randomUUID()}efgh`;
        const jobId = await enqueueCredentialAlert(dbPool, client, {
          userId: admin.userId,
          sessionId: admin.sessionId,
          value: sentinel,
        });
        const credentialBefore = await client.query<{ value_enc: Buffer; version: number }>(
          `SELECT value_enc, version FROM payment_method_credentials
            WHERE method_code='binance_pay' AND field_key='api_key'`,
        );
        const qrBefore = await client.query<{ count: string }>(
          `SELECT count(*)::text AS count FROM payment_qr_versions`,
        );

        const failingPort: TransactionalEmailPort = {
          async send() {
            return { ok: false, code: "SMTP_SEND_FAILED", retryable: true };
          },
        };
        const tick = await runEmailTick({
          db: client,
          emailPort: failingPort,
          workerId: "test",
          now: NOW,
        });
        assert.equal(tick.retried, 1);
        const job = await client.query<{
          status: string;
          attempts: number;
          last_error: string | null;
          run_at: Date;
        }>(`SELECT status, attempts, last_error, run_at FROM jobs WHERE id = $1`, [jobId]);
        assert.equal(job.rows[0]!.status, "pending");
        assert.equal(job.rows[0]!.attempts, 1);
        assert.equal(job.rows[0]!.last_error, "SMTP_SEND_FAILED");
        assert.ok(job.rows[0]!.run_at.getTime() > NOW.getTime());

        // Re-tick antes del backoff no lo reclama.
        const early = await runEmailTick({
          db: client,
          emailPort: failingPort,
          workerId: "test",
          now: new Date(NOW.getTime() + 1_000),
        });
        assert.equal(early.claimed, 0);

        const credentialAfter = await client.query<{ value_enc: Buffer; version: number }>(
          `SELECT value_enc, version FROM payment_method_credentials
            WHERE method_code='binance_pay' AND field_key='api_key'`,
        );
        assert.equal(credentialAfter.rows[0]!.version, credentialBefore.rows[0]!.version);
        assert.deepEqual(credentialAfter.rows[0]!.value_enc, credentialBefore.rows[0]!.value_enc);
        const opened = openPaymentSecret(credentialAfter.rows[0]!.value_enc, {
          methodCode: "binance_pay",
          fieldKey: "api_key",
        });
        assert.deepEqual(opened, { ok: true, value: sentinel });
        const qrAfter = await client.query<{ count: string }>(
          `SELECT count(*)::text AS count FROM payment_qr_versions`,
        );
        assert.equal(qrAfter.rows[0]!.count, qrBefore.rows[0]!.count);
      });
    },
  );
});

dbTest("U6.2: payload inválido, sin support_email y deduplicado se manejan sin enviar", async () => {
  const pool = await testPool();
  await withSavepointPool(pool, async (_dbPool, client) => {
    await isolateEmailQueue(client);
    const support = await client.query<{ support_email: string | null }>(
      `SELECT support_email::text AS support_email FROM store_settings WHERE id = true`,
    );
    const original = support.rows[0]?.support_email ?? null;
    try {
      await client.query(`UPDATE store_settings SET support_email = NULL WHERE id = true`);
      const invalidJob = await client.query<{ id: string }>(
        `INSERT INTO jobs (queue, type, payload, status, run_at, dedup_key)
         VALUES ('email', 'seguridad.payment_config_changed', $1::jsonb, 'pending', $2, $3)
         RETURNING id`,
        [
          JSON.stringify({
            methodCode: "binance_pay",
            entityKind: "credential",
            fieldKey: "api_key",
            change: "updated",
            maskedHint: "ABCD••••",
            actorUserId: randomUUID(),
            at: NOW.toISOString(),
            correlationId: randomUUID(),
            leak: "NO-PERMITIDO",
          }),
          NOW.toISOString(),
          `pcfg-invalid-${randomUUID()}`,
        ],
      );
      let sends = 0;
      const port: TransactionalEmailPort = {
        async send() {
          sends += 1;
          return { ok: true, providerMessageId: null };
        },
      };
      const tickInvalid = await runEmailTick({
        db: client,
        emailPort: port,
        workerId: "test",
        now: NOW,
      });
      assert.equal(tickInvalid.dead, 1);
      assert.equal(sends, 0);
      const invalidRow = await client.query<{ status: string; last_error: string }>(
        `SELECT status, last_error FROM jobs WHERE id = $1`,
        [invalidJob.rows[0]!.id],
      );
      assert.equal(invalidRow.rows[0]!.status, "dead");
      assert.equal(invalidRow.rows[0]!.last_error, "payload invalido");

      // Payload válido pero support_email ausente al enviar → dead sin leak.
      const missingJob = await client.query<{ id: string }>(
        `INSERT INTO jobs (queue, type, payload, status, run_at, dedup_key)
         VALUES ('email', 'seguridad.payment_config_changed', $1::jsonb, 'pending', $2, $3)
         RETURNING id`,
        [
          JSON.stringify({
            methodCode: "binance_pay",
            entityKind: "qr",
            version: 2,
            change: "published",
            sha256: "a".repeat(64),
            actorUserId: randomUUID(),
            at: NOW.toISOString(),
            correlationId: randomUUID(),
          }),
          NOW.toISOString(),
          `pcfg-missing-${randomUUID()}`,
        ],
      );
      const tickMissing = await runEmailTick({
        db: client,
        emailPort: port,
        workerId: "test",
        now: NOW,
      });
      assert.equal(tickMissing.dead, 1);
      assert.equal(sends, 0);
      const missingRow = await client.query<{ status: string; last_error: string }>(
        `SELECT status, last_error FROM jobs WHERE id = $1`,
        [missingJob.rows[0]!.id],
      );
      assert.equal(missingRow.rows[0]!.status, "dead");
      assert.equal(missingRow.rows[0]!.last_error, "sin destinatario");

      // Dedup: si el dedup_key ya está done, no se reenvía.
      await client.query(`UPDATE store_settings SET support_email = $1 WHERE id = true`, [
        "alertas@example.com",
      ]);
      const dedupKey = `pcfg-dedup-${randomUUID()}`;
      await client.query(
        `INSERT INTO jobs (queue, type, payload, status, run_at, dedup_key)
         VALUES ('email', 'seguridad.payment_config_changed', '{}'::jsonb, 'done', $1, $2)`,
        [NOW.toISOString(), dedupKey],
      );
      const dedupJob = await client.query<{ id: string }>(
        `INSERT INTO jobs (queue, type, payload, status, run_at, dedup_key)
         VALUES ('email', 'seguridad.payment_config_changed', $1::jsonb, 'pending', $2, $3)
         RETURNING id`,
        [
          JSON.stringify({
            methodCode: "binance_pay",
            entityKind: "credential",
            fieldKey: "api_key",
            change: "updated",
            maskedHint: "ABCD••••",
            actorUserId: randomUUID(),
            at: NOW.toISOString(),
            correlationId: randomUUID(),
          }),
          NOW.toISOString(),
          dedupKey,
        ],
      );
      const tickDedup = await runEmailTick({
        db: client,
        emailPort: {
          async send() {
            sends += 1;
            return { ok: true, providerMessageId: null };
          },
        },
        workerId: "test",
        now: NOW,
      });
      assert.equal(tickDedup.claimed, 1);
      assert.equal(tickDedup.duplicated, 1);
      assert.equal(sends, 0);
      const dupRow = await client.query<{ status: string }>(
        `SELECT status FROM jobs WHERE id = $1`,
        [dedupJob.rows[0]!.id],
      );
      assert.equal(dupRow.rows[0]!.status, "done");

      // Handler directo: payload inválido no lanza y marca dead.
      const directJob = await client.query<{ id: string }>(
        `INSERT INTO jobs (queue, type, payload, status, run_at, dedup_key)
         VALUES ('email', 'seguridad.payment_config_changed', '{"malo":true}'::jsonb, 'processing', $1, $2)
         RETURNING id`,
        [NOW.toISOString(), `pcfg-direct-${randomUUID()}`],
      );
      const outcome = await sendPaymentConfigAlertEmailJob({
        db: client,
        emailPort: {
          async send() {
            sends += 1;
            return { ok: true, providerMessageId: null };
          },
        },
        job: {
          id: directJob.rows[0]!.id,
          dedupKey: `pcfg-direct-${randomUUID()}`,
          payload: { malo: true },
          attempts: 1,
          maxAttempts: 8,
        },
        correlationId: randomUUID(),
        now: NOW,
      });
      assert.equal(outcome, "dead");
      assert.equal(sends, 0);
    } finally {
      await client.query(`UPDATE store_settings SET support_email = $1 WHERE id = true`, [
        original,
      ]);
    }
  });
});

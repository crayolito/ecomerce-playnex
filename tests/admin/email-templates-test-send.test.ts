/**
 * U-23 / AC-EM-13, AC-EM-14, AC-EM-11 — envío de prueba al propio admin.
 *
 * Nivel 3 sobre PG real (`playnex_test`): authz, destinatario server-side,
 * rate limit por admin con reloj inyectable, auditoría del resultado y cero
 * llamadas al transporte sin config SMTP. El transporte se inyecta (fake): no
 * hay red. El `to` del cliente se rechaza antes de cualquier efecto.
 */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, test } from "node:test";
import type { Pool, PoolClient } from "pg";
import {
  ensureSchemaOnce,
  isHappyPathAvailable,
  openHarnessPool,
  resolveTestDatabaseUrl,
  withTestTransaction,
} from "../../scripts/pg-test-harness.mjs";
import { sendTestEmail } from "../../src/features/admin/application/email-templates.ts";
import type {
  AdminDeps,
} from "../../src/features/admin/data/admin-mutation.ts";
import type { SmtpTransport } from "../../src/features/checkout/lib/email/transactional-email.ts";
import type { SmtpSendInput } from "../../src/features/cuenta/lib/smtp-transport.ts";
import { resetRateLimit, type Clock } from "../../src/lib/rate-limit/memory-rate-limit.ts";
import type { SessionDTO } from "../../src/lib/session/types.ts";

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

const ORIGINAL_SMTP: Record<string, string | undefined> = {
  SMTP_HOST: process.env.SMTP_HOST,
  SMTP_PORT: process.env.SMTP_PORT,
  SMTP_USER: process.env.SMTP_USER,
  SMTP_PASS: process.env.SMTP_PASS,
  SMTP_FROM: process.env.SMTP_FROM,
  SMTP_FROM_NAME: process.env.SMTP_FROM_NAME,
  SMTP_REPLY_TO: process.env.SMTP_REPLY_TO,
  SMTP_HELO: process.env.SMTP_HELO,
};

function setSmtpEnv(): void {
  process.env.SMTP_HOST = "smtp.sentinel-host.test";
  process.env.SMTP_USER = "smtp-sentinel-user@sentinel.test";
  process.env.SMTP_PASS = "SENTINEL-SMTP-PASS";
  delete process.env.SMTP_FROM;
  delete process.env.SMTP_FROM_NAME;
  delete process.env.SMTP_REPLY_TO;
  delete process.env.SMTP_HELO;
}

function restoreSmtpEnv(): void {
  for (const [key, value] of Object.entries(ORIGINAL_SMTP)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
}

after(async () => {
  restoreSmtpEnv();
  resetRateLimit();
  if (sharedPool) await sharedPool.end();
});

/** Cliente de TX del test con BEGIN/COMMIT/ROLLBACK → savepoints. */
function savepointPool(c: PoolClient): AdminDeps["pool"] {
  const wrapper = {
    query: (text: string, params?: unknown[]) => {
      if (text === "BEGIN") return c.query("SAVEPOINT test_send");
      if (text === "COMMIT") return c.query("RELEASE SAVEPOINT test_send");
      if (text === "ROLLBACK") return c.query("ROLLBACK TO SAVEPOINT test_send");
      return c.query(text, params);
    },
    release: () => {},
  };
  return {
    connect: async () => wrapper,
    query: (text: string, params?: unknown[]) => c.query(text, params),
  } as unknown as AdminDeps["pool"];
}

function depsFor(
  client: PoolClient,
  session: SessionDTO | null,
  clock?: Clock,
): AdminDeps {
  return {
    getSession: async () => session,
    getIp: async () => "203.0.113.7",
    pool: savepointPool(client),
    invalidate: () => {},
    securitySink: () => {},
    ...(clock ? { clock } : {}),
  };
}

async function seedAdmin(
  client: PoolClient,
  opts: { deleted?: boolean } = {},
): Promise<{ session: SessionDTO; email: string }> {
  const userId = randomUUID();
  const email = `admin-${userId}@test.local`;
  await client.query(
    `INSERT INTO users (id, email, password_hash, role, status, deleted_at)
     VALUES ($1, $2, 'x', 'admin', 'active', $3)`,
    [userId, email, opts.deleted ? new Date() : null],
  );
  return { session: { userId, role: "admin" }, email };
}

function fakeTransport(
  behavior: "ok" | "fail" = "ok",
): { sent: SmtpSendInput[]; transport: SmtpTransport } {
  const sent: SmtpSendInput[] = [];
  return {
    sent,
    transport: {
      async sendMail(input) {
        if (behavior === "fail") throw new Error("smtp down");
        sent.push(input);
        return { messageId: "test-message-id" };
      },
    },
  };
}

async function audits(client: PoolClient, userId: string): Promise<number> {
  const result = await client.query<{ n: number }>(
    `SELECT count(*)::int AS n FROM audit_log
      WHERE action = 'email_templates.test_send' AND actor_user_id = $1`,
    [userId],
  );
  return result.rows[0]!.n;
}

test("sin sesión ⇒ 401 y el transporte no se toca", { skip: !available }, async () => {
  await withTestTransaction(await testPool(), async (c) => {
    setSmtpEnv();
    const { transport, sent } = fakeTransport();
    const result = await sendTestEmail(depsFor(c, null), { eventId: "cuenta.email_verify" }, transport);
    assert.ok(!result.ok);
    assert.equal(result.error.code, "UNAUTHENTICATED");
    assert.equal(sent.length, 0);
  });
});

test("customer ⇒ 403, cero envíos y cero audit", { skip: !available }, async () => {
  await withTestTransaction(await testPool(), async (c) => {
    setSmtpEnv();
    const { transport, sent } = fakeTransport();
    const session: SessionDTO = { userId: randomUUID(), role: "customer" };
    const result = await sendTestEmail(depsFor(c, session), { eventId: "cuenta.email_verify" }, transport);
    assert.ok(!result.ok);
    assert.equal(result.error.code, "FORBIDDEN");
    assert.equal(sent.length, 0);
    assert.equal(await audits(c, session.userId), 0);
  });
});

test("`to` inyectado en el body ⇒ VALIDATION_FAILED y cero envíos", { skip: !available }, async () => {
  await withTestTransaction(await testPool(), async (c) => {
    setSmtpEnv();
    const admin = await seedAdmin(c);
    const { transport, sent } = fakeTransport();
    const result = await sendTestEmail(
      depsFor(c, admin.session),
      { eventId: "cuenta.email_verify", to: "otro@example.test" },
      transport,
    );
    assert.ok(!result.ok);
    assert.equal(result.error.code, "VALIDATION_FAILED");
    assert.equal(sent.length, 0);
  });
});

test("sin SMTP ⇒ SMTP_NOT_CONFIGURED antes del transporte y audit failed", { skip: !available }, async () => {
  await withTestTransaction(await testPool(), async (c) => {
    restoreSmtpEnv();
    delete process.env.SMTP_HOST;
    delete process.env.SMTP_USER;
    delete process.env.SMTP_PASS;
    const admin = await seedAdmin(c);
    const { transport, sent } = fakeTransport();
    const result = await sendTestEmail(depsFor(c, admin.session), { eventId: "cuenta.email_verify" }, transport);
    assert.ok(!result.ok);
    assert.equal(result.error.code, "SMTP_NOT_CONFIGURED");
    assert.equal(sent.length, 0);
    assert.equal(await audits(c, admin.session.userId), 1);

    const audit = await c.query<{ after: unknown }>(
      `SELECT after FROM audit_log WHERE actor_user_id = $1 AND action = 'email_templates.test_send'`,
      [admin.session.userId],
    );
    const after = audit.rows[0]!.after as Record<string, unknown>;
    assert.equal(after.eventId, "cuenta.email_verify");
    assert.equal(after.result, "failed");
    assert.equal(after.code, "SMTP_NOT_CONFIGURED");
  });
});

test("feliz: destinatario = users.email, asunto [PRUEBA] y draft con samples", { skip: !available }, async () => {
  await withTestTransaction(await testPool(), async (c) => {
    setSmtpEnv();
    const admin = await seedAdmin(c);
    const { transport, sent } = fakeTransport();
    const result = await sendTestEmail(
      depsFor(c, admin.session),
      {
        eventId: "pedido.manual_pendiente",
        subject: "Pedido {{orderCode}}",
        bodyText: "Hola {{fullName}}, tu pedido {{orderCode}}.",
      },
      transport,
    );
    assert.ok(result.ok);
    assert.deepEqual(result.data, { eventId: "pedido.manual_pendiente", result: "sent" });
    assert.equal(sent.length, 1);

    const message = sent[0]!;
    assert.equal(message.to, admin.email);
    assert.equal(message.subject, "[PRUEBA] Pedido PX-000123");
    assert.match(message.text, /Ana Pérez/);
    assert.match(message.text, /PX-000123/);
    assert.match(message.html ?? "", /Ana Pérez/);
    // La respuesta nunca expone valores de configuración (AC-EM-14).
    const serialized = JSON.stringify(result);
    assert.ok(!serialized.includes("smtp.sentinel-host.test"));
    assert.ok(!serialized.includes("smtp-sentinel-user@sentinel.test"));
    assert.ok(!serialized.includes("SENTINEL-SMTP-PASS"));

    assert.equal(await audits(c, admin.session.userId), 1);
    const audit = await c.query<{ after: unknown }>(
      `SELECT after FROM audit_log WHERE actor_user_id = $1 AND action = 'email_templates.test_send'`,
      [admin.session.userId],
    );
    assert.deepEqual(audit.rows[0]!.after, {
      eventId: "pedido.manual_pendiente",
      result: "sent",
      code: null,
    });
    const auditText = JSON.stringify(audit.rows[0]!.after);
    assert.ok(!auditText.includes("Ana Pérez"));
    assert.ok(!auditText.includes("PRUEBA-NO-REAL"));
    assert.ok(!auditText.includes("Pedido {{orderCode}}"));
  });
});

test("sin draft envía el efectivo (default) renderizado con samples", { skip: !available }, async () => {
  await withTestTransaction(await testPool(), async (c) => {
    setSmtpEnv();
    const admin = await seedAdmin(c);
    const { transport, sent } = fakeTransport();
    const result = await sendTestEmail(
      depsFor(c, admin.session),
      { eventId: "cuenta.email_verify" },
      transport,
    );
    assert.ok(result.ok);
    assert.equal(sent.length, 1);
    assert.equal(sent[0]!.subject, "[PRUEBA] Verificá tu email");
    assert.match(sent[0]!.text, /PRUEBA-NO-REAL/);
  });
});

test("6.º envío en la misma hora ⇒ RATE_LIMITED con retryAfterSec", { skip: !available }, async () => {
  await withTestTransaction(await testPool(), async (c) => {
    setSmtpEnv();
    const admin = await seedAdmin(c);
    const { transport, sent } = fakeTransport();
    const clock: Clock = { now: () => new Date("2026-12-13T12:00:00.000Z") };
    const deps = depsFor(c, admin.session, clock);
    resetRateLimit(`admin:email_test:${admin.session.userId}`);

    for (let attempt = 1; attempt <= 5; attempt += 1) {
      const result = await sendTestEmail(deps, { eventId: "cuenta.email_verify" }, transport);
      assert.ok(result.ok, `envío ${attempt}`);
    }
    const limited = await sendTestEmail(deps, { eventId: "cuenta.email_verify" }, transport);
    assert.ok(!limited.ok);
    assert.equal(limited.error.code, "RATE_LIMITED");
    assert.equal(typeof limited.error.retryAfterSec, "number");
    assert.ok((limited.error.retryAfterSec ?? 0) > 0);
    assert.equal(sent.length, 5);
    assert.equal(await audits(c, admin.session.userId), 5);
  });
});

test("transporte rechaza ⇒ SMTP_SEND_FAILED y audit failed", { skip: !available }, async () => {
  await withTestTransaction(await testPool(), async (c) => {
    setSmtpEnv();
    const admin = await seedAdmin(c);
    const { transport } = fakeTransport("fail");
    const result = await sendTestEmail(
      depsFor(c, admin.session),
      { eventId: "cuenta.email_verify" },
      transport,
    );
    assert.ok(!result.ok);
    assert.equal(result.error.code, "SMTP_SEND_FAILED");
    assert.equal(await audits(c, admin.session.userId), 1);
    const audit = await c.query<{ after: unknown }>(
      `SELECT after FROM audit_log WHERE actor_user_id = $1 AND action = 'email_templates.test_send'`,
      [admin.session.userId],
    );
    const after = audit.rows[0]!.after as Record<string, unknown>;
    assert.equal(after.eventId, "cuenta.email_verify");
    assert.equal(after.result, "failed");
    assert.equal(after.code, "SMTP_SEND_FAILED");
  });
});

test("admin borrado (sin email utilizable) ⇒ CONFIG_MISSING, falla cerrada", { skip: !available }, async () => {
  await withTestTransaction(await testPool(), async (c) => {
    setSmtpEnv();
    const admin = await seedAdmin(c, { deleted: true });
    const { transport, sent } = fakeTransport();
    const result = await sendTestEmail(
      depsFor(c, admin.session),
      { eventId: "cuenta.email_verify" },
      transport,
    );
    assert.ok(!result.ok);
    assert.equal(result.error.code, "CONFIG_MISSING");
    assert.equal(sent.length, 0);
  });
});

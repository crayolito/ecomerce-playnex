/**
 * AC-RE-1…4 — consumidor del outbox de correo de reembolso (owner: Checkout).
 *
 * Runtime contra el esquema real: filtro de cola/tipo, claim `SKIP LOCKED`,
 * transiciones `done|pending|dead`, dedup por `dedup_key` ya enviado y render
 * en texto simple sin datos internos.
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
import {
  claimRefundEmailJobs,
  recoverStuckRefundEmailJobs,
  runRefundEmailTick,
} from "../../src/features/checkout/lib/email/refund-state-email.ts";
import type {
  SendResult,
  TransactionalEmailMessage,
  TransactionalEmailPort,
} from "../../src/features/checkout/lib/email/transactional-email.ts";
import { createGmailSmtpEmailAdapter } from "../../src/features/checkout/lib/email/transactional-email.ts";
import type { EffectiveEmailTemplate } from "../../src/lib/email/template-store.ts";
import type { EmailEventId } from "../../src/lib/email/types.ts";
import { defaultTemplateFor } from "../../src/lib/email/defaults.ts";
import { allowlistFor } from "../../src/lib/email/events.ts";
import { renderEmail } from "../../src/lib/email/render.ts";
import { isolateEmailQueue } from "./email-queue-isolation.ts";

/** Plantilla efectiva sin DB: el default de código del evento. */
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

type SentMessage = TransactionalEmailMessage & {
  correlationId: string;
  idempotencyKey: string;
};

function fakePort(result: SendResult = { ok: true, providerMessageId: null }): {
  port: TransactionalEmailPort;
  sent: SentMessage[];
} {
  const sent: SentMessage[] = [];
  return {
    sent,
    port: {
      async send(message) {
        sent.push(message as SentMessage);
        return result;
      },
    },
  };
}

const STATUSES = ["requested", "approved", "done", "rejected"] as const;

async function insertJob(
  c: PoolClient,
  input: {
    payload: unknown;
    dedupKey: string;
    status?: "pending" | "processing" | "done" | "dead";
    runAt?: Date;
    attempts?: number;
    maxAttempts?: number;
    queue?: string;
    type?: string;
    lockedAt?: Date | null;
  },
): Promise<string> {
  const row = await c.query<{ id: string }>(
    `INSERT INTO jobs (queue, type, payload, status, run_at, attempts, max_attempts, dedup_key, locked_at, locked_by)
     VALUES ($1, $2, $3::jsonb, $4, $5, $6, $7, $8, $9, $10)
     RETURNING id`,
    [
      input.queue ?? "email",
      input.type ?? "pagos.refund_state",
      JSON.stringify(input.payload),
      input.status ?? "pending",
      (input.runAt ?? new Date()).toISOString(),
      input.attempts ?? 0,
      input.maxAttempts ?? 8,
      input.dedupKey,
      input.lockedAt ? input.lockedAt.toISOString() : null,
      input.lockedAt ? "crashed-worker" : null,
    ],
  );
  return row.rows[0].id;
}

function payloadFor(refundId: string, status: (typeof STATUSES)[number]) {
  return { template: "pagos.refund_state", to: "cliente@test.local", refundId, status };
}

async function jobRow(c: PoolClient, id: string) {
  const res = await c.query<{
    status: string;
    attempts: number;
    run_at: Date;
    last_error: string | null;
  }>(`SELECT status, attempts, run_at, last_error FROM jobs WHERE id = $1`, [id]);
  return res.rows[0];
}

test("AC-RE-1: un job por transición, sin duplicados, y solo la cola email", async (t) => {
  if (!isHappyPathAvailable()) return t.skip("playnex_test no disponible");
  const pool = await testPool();
  await withTestTransaction(pool, async (c) => {
    await isolateEmailQueue(c);
    const refundId = randomUUID();
    const ids: string[] = [];
    for (const status of STATUSES) {
      ids.push(
        await insertJob(c, {
          payload: payloadFor(refundId, status),
          dedupKey: `refund:${refundId}:${status}`,
        }),
      );
    }
    // Otra cola: el consumidor de correo no la toca.
    const otherQueue = await insertJob(c, {
      payload: { orderId: randomUUID() },
      dedupKey: `order.release:${randomUUID()}`,
      queue: "fulfillment",
      type: "order.release",
    });

    const { port, sent } = fakePort();
    const now = new Date();
    const first = await runRefundEmailTick({ db: c, emailPort: port, workerId: "test", now });

    assert.equal(first.claimed, 4);
    assert.equal(first.sent, 4);
    assert.equal(sent.length, 4);
    // Un correo por transición: las cuatro, en texto de usuario.
    assert.deepEqual(
      sent.map((message) => (message as { variables: { status: string } }).variables.status).sort(),
      ["aprobado", "completado", "rechazado", "solicitado"],
    );
    assert.ok(sent.every((message) => message.template === "pagos.refund_state"));
    for (const id of ids) assert.equal((await jobRow(c, id)).status, "done");
    assert.equal((await jobRow(c, otherQueue)).status, "pending");

    // Segundo tick: nada que reenviar (sin duplicados).
    const second = await runRefundEmailTick({ db: c, emailPort: port, workerId: "test", now });
    assert.equal(second.claimed, 0);
    assert.equal(sent.length, 4);
  });
});

test("AC-RE-1: el correo lleva el código de pedido del job y descarta uno inválido", async (t) => {
  if (!isHappyPathAvailable()) return t.skip("playnex_test no disponible");
  const pool = await testPool();
  await withTestTransaction(pool, async (c) => {
    await isolateEmailQueue(c);
    const withCode = randomUUID();
    await insertJob(c, {
      payload: { ...payloadFor(withCode, "done"), orderCode: "PX-001042" },
      dedupKey: `refund:${withCode}:done`,
    });
    const garbage = randomUUID();
    await insertJob(c, {
      payload: { ...payloadFor(garbage, "done"), orderCode: "x".repeat(41) },
      dedupKey: `refund:${garbage}:done`,
    });

    const { port, sent } = fakePort();
    const result = await runRefundEmailTick({ db: c, emailPort: port, workerId: "test" });

    assert.equal(result.sent, 2);
    const variables = new Map(
      sent.map((message) => [
        message.idempotencyKey,
        message.variables as { status: string; orderCode?: string },
      ]),
    );
    assert.equal(variables.get(`refund:${withCode}:done`)?.orderCode, "PX-001042");
    // Frontera: un código fuera de rango no se reenvía a la plantilla.
    assert.equal(variables.get(`refund:${garbage}:done`)?.orderCode, undefined);
  });
});

test("AC-RE-1: un dedup_key ya enviado no reenvía", async (t) => {
  if (!isHappyPathAvailable()) return t.skip("playnex_test no disponible");
  const pool = await testPool();
  await withTestTransaction(pool, async (c) => {
    await isolateEmailQueue(c);
    const refundId = randomUUID();
    const dedupKey = `refund:${refundId}:done`;
    await insertJob(c, { payload: payloadFor(refundId, "done"), dedupKey, status: "done" });
    const repeated = await insertJob(c, {
      payload: payloadFor(refundId, "done"),
      dedupKey,
    });

    const { port, sent } = fakePort();
    const result = await runRefundEmailTick({ db: c, emailPort: port, workerId: "test" });

    assert.equal(result.duplicated, 1);
    assert.equal(result.sent, 0);
    assert.equal(sent.length, 0);
    assert.equal((await jobRow(c, repeated)).status, "done");
  });
});

test("AC-RE-2: el correo es texto simple sin motivo, montos, tokens ni datos ajenos", async (t) => {
  if (!isHappyPathAvailable()) return t.skip("playnex_test no disponible");
  const pool = await testPool();
  await withTestTransaction(pool, async (c) => {
    await isolateEmailQueue(c);
    const refundId = randomUUID();
    // Payload con campos que NUNCA deben llegar al correo.
    await insertJob(c, {
      payload: {
        ...payloadFor(refundId, "rejected"),
        reason: "sospecha de fraude interno",
        guestWhatsapp: "+59170000000",
        amountBob: "1234.56",
        destination: "wallet",
        accessToken: "tok_vivo_no_filtrar",
        otherUserEmail: "otro@test.local",
      },
      dedupKey: `refund:${refundId}:rejected`,
    });

    // Se renderiza con el adaptador real: lo que se audita es el cuerpo enviado.
    const bodies: { subject: string; text: string }[] = [];
    const adapter = createGmailSmtpEmailAdapter({
      env: {
        NODE_ENV: "test",
        SMTP_HOST: "smtp.test.local",
        SMTP_USER: "no-reply@test.local",
        SMTP_PASS: "secret",
      },
      transport: {
        async sendMail(input) {
          bodies.push({ subject: input.subject, text: input.text });
          return { messageId: "msg-1" };
        },
      },
      resolveTemplate: async (id) => defaultTemplate(id),
      renderEmail,
    });

    const result = await runRefundEmailTick({ db: c, emailPort: adapter, workerId: "test" });
    assert.equal(result.sent, 1);
    assert.equal(bodies.length, 1);

    const body = bodies[0];
    assert.match(body.text, /rechazado/);
    for (const leak of [
      "sospecha de fraude",
      "+59170000000",
      "1234.56",
      "wallet",
      "tok_vivo_no_filtrar",
      "otro@test.local",
      refundId,
    ]) {
      assert.equal(body.text.includes(leak), false, `el cuerpo no debe filtrar ${leak}`);
      assert.equal(body.subject.includes(leak), false, `el asunto no debe filtrar ${leak}`);
    }
  });
});

test("AC-RE-3: retryable ⇒ pending con backoff; no-retryable ⇒ dead con alerta", async (t) => {
  if (!isHappyPathAvailable()) return t.skip("playnex_test no disponible");
  const pool = await testPool();
  await withTestTransaction(pool, async (c) => {
    await isolateEmailQueue(c);
    const retryable = await insertJob(c, {
      payload: payloadFor(randomUUID(), "approved"),
      dedupKey: `refund:${randomUUID()}:approved`,
    });
    const permanent = await insertJob(c, {
      payload: payloadFor(randomUUID(), "approved"),
      dedupKey: `refund:${randomUUID()}:approved`,
    });

    const now = new Date();
    // Primero: el que falla reintentable.
    const retryPort = fakePort({ ok: false, code: "SMTP_SEND_FAILED", retryable: true });
    await runRefundEmailTick({
      db: c,
      emailPort: retryPort.port,
      workerId: "test",
      now,
      limit: 1,
    });
    const pending = await jobRow(c, retryable);
    assert.equal(pending.status, "pending");
    assert.equal(pending.attempts, 1);
    assert.ok(pending.run_at.getTime() > now.getTime(), "backoff mueve run_at al futuro");
    assert.equal(pending.last_error, "SMTP_SEND_FAILED");

    // Segundo: el permanente (config ausente) muere.
    const alerts: string[] = [];
    const original = console.error;
    console.error = (line: unknown) => {
      alerts.push(String(line));
    };
    try {
      await runRefundEmailTick({
        db: c,
        emailPort: fakePort({ ok: false, code: "SMTP_CONFIG_MISSING", retryable: false }).port,
        workerId: "test",
        now,
        limit: 1,
      });
    } finally {
      console.error = original;
    }
    const dead = await jobRow(c, permanent);
    assert.equal(dead.status, "dead");
    assert.equal(dead.last_error, "SMTP_CONFIG_MISSING");
    assert.equal(alerts.length, 1);
    assert.match(alerts[0], /email\.refund_state\.dead/);
  });
});

test("AC-RE-3: intentos agotados ⇒ dead", async (t) => {
  if (!isHappyPathAvailable()) return t.skip("playnex_test no disponible");
  const pool = await testPool();
  await withTestTransaction(pool, async (c) => {
    await isolateEmailQueue(c);
    const exhausted = await insertJob(c, {
      payload: payloadFor(randomUUID(), "done"),
      dedupKey: `refund:${randomUUID()}:done`,
      attempts: 7,
      maxAttempts: 8,
    });

    const original = console.error;
    console.error = () => {};
    try {
      await runRefundEmailTick({
        db: c,
        emailPort: fakePort({ ok: false, code: "SMTP_SEND_FAILED", retryable: true }).port,
        workerId: "test",
      });
    } finally {
      console.error = original;
    }

    const row = await jobRow(c, exhausted);
    assert.equal(row.status, "dead");
    assert.equal(row.attempts, 8);
  });
});

test("AC-RE-1: payload inválido no se envía y muere sin reintento", async (t) => {
  if (!isHappyPathAvailable()) return t.skip("playnex_test no disponible");
  const pool = await testPool();
  await withTestTransaction(pool, async (c) => {
    await isolateEmailQueue(c);
    const bad = await insertJob(c, {
      payload: { template: "pagos.refund_state", to: "no-es-correo", refundId: randomUUID(), status: "done" },
      dedupKey: `refund:${randomUUID()}:done`,
    });

    const { port, sent } = fakePort();
    const original = console.error;
    console.error = () => {};
    try {
      const result = await runRefundEmailTick({ db: c, emailPort: port, workerId: "test" });
      assert.equal(result.dead, 1);
    } finally {
      console.error = original;
    }
    assert.equal(sent.length, 0);
    assert.equal((await jobRow(c, bad)).status, "dead");
  });
});

test("AC-RE-1: recupera jobs `processing` colgados y los reclama", async (t) => {
  if (!isHappyPathAvailable()) return t.skip("playnex_test no disponible");
  const pool = await testPool();
  await withTestTransaction(pool, async (c) => {
    await isolateEmailQueue(c);
    const now = new Date();
    const stuck = await insertJob(c, {
      payload: payloadFor(randomUUID(), "requested"),
      dedupKey: `refund:${randomUUID()}:requested`,
      status: "processing",
      lockedAt: new Date(now.getTime() - 30 * 60_000),
      // `run_at` fijado a `now`: si el INSERT tomara su propio reloj podía caer en el
      // milisegundo siguiente y `claimRefundEmailJobs` (run_at <= now) no lo reclamaría.
      runAt: now,
    });

    const recovered = await recoverStuckRefundEmailJobs(c, new Date(now.getTime() - 5 * 60_000));
    assert.equal(recovered, 1);

    const claimed = await claimRefundEmailJobs(c, { now, limit: 10, workerId: "test" });
    assert.deepEqual(
      claimed.map((job) => job.id),
      [stuck],
    );
  });
});

test("AC-RE-4: el consumidor no lee ni escribe `refunds` (no abre su TX)", async (t) => {
  if (!isHappyPathAvailable()) return t.skip("playnex_test no disponible");
  const pool = await testPool();
  await withTestTransaction(pool, async (c) => {
    await isolateEmailQueue(c);
    const before = await c.query<{ total: string }>(`SELECT count(*)::text AS total FROM refunds`);
    // `refundId` inexistente: si el consumidor dependiera de `refunds`, esto fallaría.
    const missingRefund = randomUUID();
    await insertJob(c, {
      payload: payloadFor(missingRefund, "approved"),
      dedupKey: `refund:${missingRefund}:approved`,
    });

    const { port, sent } = fakePort();
    const result = await runRefundEmailTick({ db: c, emailPort: port, workerId: "test" });

    assert.equal(result.sent, 1);
    assert.equal(sent.length, 1);
    const after = await c.query<{ total: string }>(`SELECT count(*)::text AS total FROM refunds`);
    assert.equal(after.rows[0].total, before.rows[0].total);
  });
});

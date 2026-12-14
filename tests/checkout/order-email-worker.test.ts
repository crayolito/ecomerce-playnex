/**
 * U-17 / AC-EM-15/16/17/18/19 (worker) — nivel 3 contra `playnex_test`.
 * Claim único, token del invitado emitido en runtime, backoff y `dead` tipados.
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
import { isolateEmailQueue } from "./email-queue-isolation.ts";
import {
  ORDER_EMAIL_JOB_TYPES,
  claimOrderEmailJobs,
  recoverStuckOrderEmailJobs,
  sendOrderEmailJob,
  type ClaimedOrderEmailJob,
} from "../../src/features/checkout/lib/email/order-email.ts";
import { resolveEmailDeliveryToken } from "../../src/features/checkout/lib/order-access.ts";
import type {
  TransactionalEmailMessage,
  TransactionalEmailPort,
} from "../../src/features/checkout/lib/email/transactional-email.ts";

const hasDb = isHappyPathAvailable();

// La URL del correo se arma con `getAppUrl()`; fijamos el entorno de dev para
// que esta caracterización de links no dependa de `NEXT_PUBLIC_APP_URL` del
// proceso que corre la suite.
const previousAppUrl = process.env.NEXT_PUBLIC_APP_URL;
process.env.NEXT_PUBLIC_APP_URL = "http://localhost:3000";
let sharedPool: Pool | null = null;

async function pool(): Promise<Pool> {
  if (!sharedPool) {
    const url = resolveTestDatabaseUrl();
    assert.ok(url);
    ensureSchemaOnce(url);
    sharedPool = await openHarnessPool(url);
  }
  return sharedPool;
}

after(async () => {
  if (previousAppUrl === undefined) delete process.env.NEXT_PUBLIC_APP_URL;
  else process.env.NEXT_PUBLIC_APP_URL = previousAppUrl;
  if (sharedPool) await sharedPool.end();
});

type Sent = TransactionalEmailMessage & { to: string };
type OrderSent = Extract<
  Sent,
  { template: "pedido.manual_pendiente" | "pedido.automatico_listo" }
>;

/** Narrow explícito del mensaje de pedido (el puerto es una unión de eventos). */
function assertOrderMessage(message: Sent): OrderSent {
  if (
    message.template !== "pedido.manual_pendiente" &&
    message.template !== "pedido.automatico_listo"
  ) {
    throw new Error(`mensaje inesperado: ${message.template}`);
  }
  return message;
}

function fakePort(
  result: Awaited<ReturnType<TransactionalEmailPort["send"]>> = {
    ok: true,
    providerMessageId: null,
  },
): { port: TransactionalEmailPort; sent: Sent[] } {
  const sent: Sent[] = [];
  return {
    sent,
    port: {
      async send(message) {
        sent.push(message as Sent);
        return result;
      },
    },
  };
}

async function seedOrder(
  c: PoolClient,
  input: { guestEmail?: string | null; userId?: string | null; total?: string },
): Promise<string> {
  const id = randomUUID();
  let userId = input.userId ?? null;
  if (!input.guestEmail && !userId) {
    userId = randomUUID();
    await c.query(
      `INSERT INTO users (id, email, password_hash, full_name, role)
       VALUES ($1, $2, 'x', 'Ana Pérez', 'customer')`,
      [userId, `u-${userId}@test.local`],
    );
  }
  const isGuest = input.guestEmail != null;
  await c.query(
    `INSERT INTO orders
       (id, user_id, guest_email, buyer_type, status, price_audience, fx_rate_to_bob,
        subtotal, total, paid_at)
     VALUES ($1, $2, $3, $4, 'paid', 'client', 1, $5::numeric, $5::numeric, now())`,
    [id, userId, input.guestEmail ?? null, isGuest ? "guest" : "customer", input.total ?? "25.50"],
  );
  return id;
}

async function seedItem(
  c: PoolClient,
  input: { orderId: string; type: "own_stock" | "manual_chat"; status: string },
): Promise<void> {
  const productId = randomUUID();
  await c.query(
    `INSERT INTO products (id, title, slug, status) VALUES ($1, $2, $3, 'active')`,
    [productId, `P ${productId}`, `p-${productId}`],
  );
  const variantId = randomUUID();
  await c.query(
    `INSERT INTO product_variants
       (id, product_id, name, fulfillment_type, price_mode, list_price, is_enabled)
     VALUES ($1, $2, 'v', $3, 'fixed', 10, true)`,
    [variantId, productId, input.type],
  );
  await c.query(
    `INSERT INTO order_items
       (id, order_id, variant_id, product_title, variant_name, fulfillment_type,
        quantity, list_price, unit_price, line_total, fulfillment_status)
     VALUES ($1, $2, $3, 'Recarga', 'Variante', $4, 1, 10, 10, 10, $5)`,
    [randomUUID(), input.orderId, variantId, input.type, input.status],
  );
}

async function enqueue(
  c: PoolClient,
  input: { event: "pedido.manual_pendiente" | "pedido.automatico_listo"; orderId: string },
): Promise<void> {
  await c.query(
    `INSERT INTO jobs (queue, type, payload, run_at, dedup_key)
     VALUES ('email', $1, $2::jsonb, now(), $3)`,
    [
      input.event,
      JSON.stringify({ event: input.event, orderId: input.orderId }),
      `email:${input.event}:${input.orderId}`,
    ],
  );
}

async function claimOne(c: PoolClient, now: Date, workerId: string): Promise<ClaimedOrderEmailJob> {
  const jobs = await claimOrderEmailJobs(c, {
    now,
    limit: 1,
    workerId,
    types: ORDER_EMAIL_JOB_TYPES,
  });
  assert.equal(jobs.length, 1);
  return jobs[0]!;
}

async function jobRow(c: PoolClient, id: string): Promise<{ status: string; last_error: string | null; run_at: Date }> {
  const result = await c.query<{ status: string; last_error: string | null; run_at: Date }>(
    `SELECT status, last_error, run_at FROM jobs WHERE id = $1`,
    [id],
  );
  return result.rows[0]!;
}

test("worker invitado: token en runtime, URL /pedido y hash-only en DB", { skip: !hasDb }, async () => {
  const p = await pool();
  await withTestTransaction(p, async (c) => {
    await isolateEmailQueue(c);
    const guestEmail = `guest-${randomUUID()}@test.local`;
    const orderId = await seedOrder(c, { guestEmail });
    await seedItem(c, { orderId, type: "manual_chat", status: "awaiting_manual" });
    await enqueue(c, { event: "pedido.manual_pendiente", orderId });

    const now = new Date();
    const job = await claimOne(c, now, "w1");
    const { port, sent } = fakePort();
    const outcome = await sendOrderEmailJob({
      db: c,
      emailPort: port,
      job,
      correlationId: "corr-1",
    });
    assert.equal(outcome, "sent");
    assert.equal(sent.length, 1);
    const message = assertOrderMessage(sent[0]!);
    assert.equal(message.template, "pedido.manual_pendiente");
    assert.equal(message.to, guestEmail);
    assert.equal(message.variables.orderCode, (await c.query<{ public_code: string }>(
      `SELECT public_code FROM orders WHERE id = $1`,
      [orderId],
    )).rows[0]!.public_code);
    assert.match(message.variables.orderUrl, /^http:\/\/localhost:3000\/pedido\/[A-Za-z0-9_-]+$/);
    assert.equal(message.variables.supportUrl, "http://localhost:3000/soporte");

    const token = message.variables.orderUrl.split("/").pop()!;
    const resolved = await resolveEmailDeliveryToken(c, token);
    assert.equal(resolved?.orderId, orderId);

    const stored = await c.query<{ token_hash: Buffer; purpose: string }>(
      `SELECT token_hash, purpose FROM order_access_tokens WHERE order_id = $1`,
      [orderId],
    );
    assert.equal(stored.rows.length, 1);
    assert.equal(stored.rows[0]!.token_hash.length, 32);
    assert.equal(stored.rows[0]!.purpose, "email_delivery");

    const jobs = await c.query<{ payload: unknown }>(`SELECT payload FROM jobs`);
    assert.equal(JSON.stringify(jobs.rows).includes(token), false);
    assert.equal((await jobRow(c, job.id)).status, "done");
  });
});

test("worker registrado: /cuenta/ordenes sin emitir token", { skip: !hasDb }, async () => {
  const p = await pool();
  await withTestTransaction(p, async (c) => {
    await isolateEmailQueue(c);
    const orderId = await seedOrder(c, {});
    await seedItem(c, { orderId, type: "own_stock", status: "delivered" });
    await enqueue(c, { event: "pedido.automatico_listo", orderId });

    const job = await claimOne(c, new Date(), "w1");
    const { port, sent } = fakePort();
    const outcome = await sendOrderEmailJob({
      db: c,
      emailPort: port,
      job,
      correlationId: "corr-2",
    });
    assert.equal(outcome, "sent");
    const message = assertOrderMessage(sent[0]!);
    assert.equal(message.variables.orderUrl, "http://localhost:3000/cuenta/ordenes");
    assert.equal(message.variables.fullName, "Ana Pérez");

    const tokens = await c.query(`SELECT 1 FROM order_access_tokens WHERE order_id = $1`, [orderId]);
    assert.equal(tokens.rowCount, 0);
  });
});

test("worker: SMTP_SEND_FAILED reintenta con backoff y nuevo token", { skip: !hasDb }, async () => {
  const p = await pool();
  await withTestTransaction(p, async (c) => {
    await isolateEmailQueue(c);
    const orderId = await seedOrder(c, { guestEmail: `g-${randomUUID()}@test.local` });
    await seedItem(c, { orderId, type: "manual_chat", status: "awaiting_manual" });
    await enqueue(c, { event: "pedido.manual_pendiente", orderId });

    const first = await claimOne(c, new Date(), "w1");
    const failing = fakePort({ ok: false, code: "SMTP_SEND_FAILED", retryable: true });
    const outcome = await sendOrderEmailJob({
      db: c,
      emailPort: failing.port,
      job: first,
      correlationId: "corr-3",
    });
    assert.equal(outcome, "retried");
    const row = await jobRow(c, first.id);
    assert.equal(row.status, "pending");
    assert.equal(row.last_error, "SMTP_SEND_FAILED");
    assert.ok(row.run_at.getTime() > Date.now());

    // Segundo intento (nuevo claim, reloj adelantado): token nuevo.
    const second = await claimOne(c, new Date(Date.now() + 3_600_000), "w1");
    const { port, sent } = fakePort();
    assert.equal(
      await sendOrderEmailJob({ db: c, emailPort: port, job: second, correlationId: "corr-3" }),
      "sent",
    );
    const tokens = await c.query<{ token_hash: Buffer }>(
      `SELECT token_hash FROM order_access_tokens WHERE order_id = $1`,
      [orderId],
    );
    assert.equal(tokens.rows.length, 2);
    assert.equal(
      tokens.rows[0]!.token_hash.equals(tokens.rows[1]!.token_hash),
      false,
    );
    assert.equal(sent[0]!.template, "pedido.manual_pendiente");
  });
});

test("worker: TEMPLATE_INVALID va a dead, no reintenta", { skip: !hasDb }, async () => {
  const p = await pool();
  await withTestTransaction(p, async (c) => {
    await isolateEmailQueue(c);
    const orderId = await seedOrder(c, {});
    await seedItem(c, { orderId, type: "manual_chat", status: "awaiting_manual" });
    await enqueue(c, { event: "pedido.manual_pendiente", orderId });

    const job = await claimOne(c, new Date(), "w1");
    const { port } = fakePort({ ok: false, code: "TEMPLATE_INVALID", retryable: false });
    const outcome = await sendOrderEmailJob({
      db: c,
      emailPort: port,
      job,
      correlationId: "corr-4",
    });
    assert.equal(outcome, "dead");
    const row = await jobRow(c, job.id);
    assert.equal(row.status, "dead");
    assert.equal(row.last_error, "TEMPLATE_INVALID");
  });
});

test("worker: payload inválido y pedido inexistente → dead; duplicado no reenvía", { skip: !hasDb }, async () => {
  const p = await pool();
  await withTestTransaction(p, async (c) => {
    await isolateEmailQueue(c);
    const now = new Date();
    const { port, sent } = fakePort();

    const invalidPayload = { event: "otro.evento", orderId: randomUUID() };
    const invalidInsert = await c.query<{ id: string }>(
      `INSERT INTO jobs (queue, type, payload, run_at, dedup_key)
       VALUES ('email', 'pedido.manual_pendiente', $1::jsonb, now(), 'email:pedido.manual_pendiente:x')
       RETURNING id`,
      [JSON.stringify(invalidPayload)],
    );
    const invalid: ClaimedOrderEmailJob = {
      id: invalidInsert.rows[0]!.id,
      type: "pedido.manual_pendiente",
      dedupKey: "email:pedido.manual_pendiente:x",
      payload: invalidPayload,
      attempts: 0,
      maxAttempts: 8,
    };
    assert.equal(
      await sendOrderEmailJob({ db: c, emailPort: port, job: invalid, correlationId: "corr-5" }),
      "dead",
    );
    assert.equal(sent.length, 0);

    const ghostOrderId = randomUUID();
    await enqueue(c, { event: "pedido.automatico_listo", orderId: ghostOrderId });
    const ghost = await claimOne(c, now, "w1");
    assert.equal(
      await sendOrderEmailJob({ db: c, emailPort: port, job: ghost, correlationId: "corr-5" }),
      "dead",
    );
    assert.equal((await jobRow(c, ghost.id)).last_error, "pedido inexistente");

    const orderId = await seedOrder(c, {});
    await seedItem(c, { orderId, type: "own_stock", status: "delivered" });
    await enqueue(c, { event: "pedido.automatico_listo", orderId });
    const dedup = `email:pedido.automatico_listo:${orderId}`;
    await c.query(`UPDATE jobs SET status = 'done', finished_at = now() WHERE dedup_key = $1`, [dedup]);
    // `done` libera la clave: el productor puede re-encolar un duplicado vivo.
    await enqueue(c, { event: "pedido.automatico_listo", orderId });
    const duplicate = await claimOne(c, now, "w1");
    assert.equal(
      await sendOrderEmailJob({ db: c, emailPort: port, job: duplicate, correlationId: "corr-5" }),
      "duplicated",
    );
    assert.equal(sent.length, 0);
    assert.equal((await jobRow(c, duplicate.id)).status, "done");
  });
});

test("worker: recover devuelve a pending los processing colgados", { skip: !hasDb }, async () => {
  const p = await pool();
  await withTestTransaction(p, async (c) => {
    await isolateEmailQueue(c);
    const orderId = await seedOrder(c, {});
    await enqueue(c, { event: "pedido.automatico_listo", orderId });
    const now = new Date();
    const job = await claimOne(c, now, "w1");
    assert.equal((await jobRow(c, job.id)).status, "processing");

    const recovered = await recoverStuckOrderEmailJobs(c, {
      now: new Date(now.getTime() + 6 * 60_000),
    });
    assert.equal(recovered, 1);
    assert.equal((await jobRow(c, job.id)).status, "pending");
  });
});

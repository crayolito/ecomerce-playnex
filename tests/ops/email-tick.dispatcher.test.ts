/**
 * U-18 / AC-EM-21 (dispatcher) — nivel 3 contra `playnex_test`.
 *
 * `email-tick` deja de asumir reembolso: un solo claim de la cola `email`
 * despacha por `type` a los 4 handlers (refund + los 2 de pedido + aviso de pagos), respeta el
 * tope por corrida y manda a `dead` un tipo sin handler. El contrato `{ data }`
 * no cambia (lo congela `tests/ops/email-tick.contract.test.ts`).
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
import { isolateEmailQueue } from "../checkout/email-queue-isolation.ts";
import {
  EMAIL_TICK_JOB_TYPES,
  EMAIL_TICK_LIMIT,
  runEmailTick,
} from "../../src/features/checkout/lib/email/email-tick.ts";
import type {
  TransactionalEmailMessage,
  TransactionalEmailPort,
} from "../../src/features/checkout/lib/email/transactional-email.ts";

const hasDb = isHappyPathAvailable();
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
  if (sharedPool) await sharedPool.end();
});

function fakePort(
  result: Awaited<ReturnType<TransactionalEmailPort["send"]>> = {
    ok: true,
    providerMessageId: null,
  },
): { port: TransactionalEmailPort; sent: TransactionalEmailMessage[] } {
  const sent: TransactionalEmailMessage[] = [];
  return {
    sent,
    port: {
      async send(message) {
        sent.push(message);
        return result;
      },
    },
  };
}

async function insertJob(
  c: PoolClient,
  input: {
    type: string;
    payload: unknown;
    dedupKey: string;
    runAt?: Date;
  },
): Promise<string> {
  const row = await c.query<{ id: string }>(
    `INSERT INTO jobs (queue, type, payload, status, run_at, dedup_key)
     VALUES ('email', $1, $2::jsonb, 'pending', $3, $4)
     RETURNING id`,
    [
      input.type,
      JSON.stringify(input.payload),
      (input.runAt ?? new Date()).toISOString(),
      input.dedupKey,
    ],
  );
  return row.rows[0]!.id;
}

function refundPayload(): Record<string, unknown> {
  return {
    template: "pagos.refund_state",
    to: "cliente@test.local",
    refundId: randomUUID(),
    status: "done",
  };
}

async function seedOrder(
  c: PoolClient,
  input: {
    guestEmail: string | null;
    itemType: "own_stock" | "manual_chat";
    itemStatus: string;
  },
): Promise<string> {
  const orderId = randomUUID();
  let userId: string | null = null;
  if (input.guestEmail === null) {
    userId = randomUUID();
    await c.query(
      `INSERT INTO users (id, email, password_hash, full_name, role)
       VALUES ($1, $2, 'x', 'Ana Pérez', 'customer')`,
      [userId, `u-${userId}@test.local`],
    );
  }
  await c.query(
    `INSERT INTO orders
       (id, user_id, guest_email, buyer_type, status, price_audience, fx_rate_to_bob,
        subtotal, total, paid_at)
     VALUES ($1, $2, $3, $4, 'paid', 'client', 1, 25.50, 25.50, now())`,
    [orderId, userId, input.guestEmail, input.guestEmail ? "guest" : "customer"],
  );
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
    [variantId, productId, input.itemType],
  );
  await c.query(
    `INSERT INTO order_items
       (id, order_id, variant_id, product_title, variant_name, fulfillment_type,
        quantity, list_price, unit_price, line_total, fulfillment_status)
     VALUES ($1, $2, $3, 'Recarga', 'Variante', $4, 1, 10, 10, 10, $5)`,
    [randomUUID(), orderId, variantId, input.itemType, input.itemStatus],
  );
  return orderId;
}

async function seedOrderJob(
  c: PoolClient,
  event: "pedido.manual_pendiente" | "pedido.automatico_listo",
): Promise<string> {
  const orderId = await seedOrder(
    c,
    event === "pedido.manual_pendiente"
      ? { guestEmail: `guest-${randomUUID()}@test.local`, itemType: "manual_chat", itemStatus: "awaiting_manual" }
      : { guestEmail: null, itemType: "own_stock", itemStatus: "delivered" },
  );
  return insertJob(c, {
    type: event,
    payload: { event, orderId },
    dedupKey: `email:${event}:${orderId}`,
  });
}

async function jobRow(
  c: PoolClient,
  id: string,
): Promise<{ status: string; last_error: string | null }> {
  const result = await c.query<{ status: string; last_error: string | null }>(
    `SELECT status, last_error FROM jobs WHERE id = $1`,
    [id],
  );
  return result.rows[0]!;
}

test("AC-EM-21: un tick despacha refund y los 2 eventos de pedido", { skip: !hasDb }, async () => {
  const p = await pool();
  await withTestTransaction(p, async (c) => {
    await isolateEmailQueue(c);
    const refundId = await insertJob(c, {
      type: "pagos.refund_state",
      payload: refundPayload(),
      dedupKey: `refund:${randomUUID()}:done`,
    });
    const manualId = await seedOrderJob(c, "pedido.manual_pendiente");
    const automaticoId = await seedOrderJob(c, "pedido.automatico_listo");

    const { port, sent } = fakePort();
    const result = await runEmailTick({ db: c, emailPort: port, workerId: "test" });

    assert.equal(result.claimed, 3);
    assert.equal(result.sent, 3);
    assert.equal(sent.length, 3);
    assert.deepEqual(
      sent.map((message) => message.template).sort(),
      ["pagos.refund_state", "pedido.automatico_listo", "pedido.manual_pendiente"],
    );
    for (const id of [refundId, manualId, automaticoId]) {
      assert.equal((await jobRow(c, id)).status, "done");
    }

    // Segundo tick: la cola quedó vacía, nada se reenvía.
    const second = await runEmailTick({ db: c, emailPort: port, workerId: "test" });
    assert.equal(second.claimed, 0);
    assert.equal(sent.length, 3);
  });
});

test("AC-EM-21: un `type` sin handler va a dead con razón, sin reintento", { skip: !hasDb }, async () => {
  const p = await pool();
  await withTestTransaction(p, async (c) => {
    await isolateEmailQueue(c);
    const unknownId = await insertJob(c, {
      type: "email.tipo_desconocido",
      payload: { hola: "mundo" },
      dedupKey: `email:desconocido:${randomUUID()}`,
    });

    const { port, sent } = fakePort();
    const result = await runEmailTick({ db: c, emailPort: port, workerId: "test" });

    assert.equal(result.claimed, 1);
    assert.equal(result.dead, 1);
    assert.equal(result.sent, 0);
    assert.equal(sent.length, 0);
    const row = await jobRow(c, unknownId);
    assert.equal(row.status, "dead");
    assert.equal(row.last_error, "tipo desconocido");
  });
});

test("AC-EM-21: el tope por corrida es el lote compartido (≤10) entre tipos", { skip: !hasDb }, async () => {
  const p = await pool();
  await withTestTransaction(p, async (c) => {
    await isolateEmailQueue(c);
    const ids: string[] = [];
    for (let index = 0; index < EMAIL_TICK_LIMIT + 2; index += 1) {
      ids.push(
        await insertJob(c, {
          type: "pagos.refund_state",
          payload: refundPayload(),
          dedupKey: `refund:${randomUUID()}:done`,
        }),
      );
    }

    const { port, sent } = fakePort();
    const first = await runEmailTick({ db: c, emailPort: port, workerId: "test" });
    assert.equal(first.claimed, EMAIL_TICK_LIMIT);
    assert.equal(first.sent, EMAIL_TICK_LIMIT);
    assert.equal(sent.length, EMAIL_TICK_LIMIT);

    const second = await runEmailTick({ db: c, emailPort: port, workerId: "test" });
    assert.equal(second.claimed, 2);
    assert.equal(second.sent, 2);
    assert.equal(sent.length, EMAIL_TICK_LIMIT + 2);
    for (const id of ids) assert.equal((await jobRow(c, id)).status, "done");
  });
});

test("AC-EM-21: los tipos declarados son exactamente los 4 despachados", () => {
  assert.deepEqual([...EMAIL_TICK_JOB_TYPES].sort(), [
    "pagos.refund_state",
    "pedido.automatico_listo",
    "pedido.manual_pendiente",
    "seguridad.payment_config_changed",
  ]);
  assert.equal(EMAIL_TICK_LIMIT, 10);
});

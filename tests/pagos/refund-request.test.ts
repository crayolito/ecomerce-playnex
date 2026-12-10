/**
 * U2 — `requestRefund`: solicitud por ítem, idempotencia conversación+ítem,
 * compuerta antifraude, tope por ítem y outbox en la misma TX.
 */
import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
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
  REFUND_EXCEEDS_ITEM_PAID,
  REFUND_ITEM_ALREADY_ACTIVE,
  REFUND_ITEM_NOT_IN_ORDER,
  REFUND_REQUEST_INVALID,
} from "../../src/lib/errors/codes.ts";
import { BusinessError } from "../../src/lib/errors/problem.ts";
import { addDecimals } from "../../src/features/payments/lib/refund-state.ts";
import {
  requestRefund,
  type RequestRefundInput,
} from "../../src/features/payments/lib/request-refund.ts";
import type { OrderReleasePort } from "../../src/features/payments/ports/order-release-port.ts";

const released: OrderReleasePort = {
  isReleasedForRefund: async () => true,
};
const notReleased: OrderReleasePort = {
  isReleasedForRefund: async () => false,
};

let sharedPool: Pool | null = null;
async function testPool(): Promise<Pool> {
  if (!isHappyPathAvailable()) throw new Error("playnex_test no disponible");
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

async function seedUser(c: PoolClient, role = "customer"): Promise<string> {
  const row = await c.query<{ id: string; email: string }>(
    `INSERT INTO users (email, password_hash, role) VALUES ($1,'x',$2)
     RETURNING id, email`,
    [`r-${randomUUID().slice(0, 8)}@example.com`, role],
  );
  return row.rows[0].id;
}

async function seedVariant(c: PoolClient): Promise<string> {
  const productId = randomUUID();
  await c.query(
    `INSERT INTO products (id, title, slug, status) VALUES ($1, $2, $3, 'active')`,
    [productId, `P ${productId}`, `p-${productId}`],
  );
  const variantId = randomUUID();
  await c.query(
    `INSERT INTO product_variants
       (id, product_id, name, fulfillment_type, price_mode, list_price, is_enabled)
     VALUES ($1, $2, 'v', 'own_stock', 'fixed', 10, true)`,
    [variantId, productId],
  );
  return variantId;
}

type Fixture = {
  orderId: string;
  paymentId: string;
  itemIds: string[];
  conversationId: string;
  userEmail: string | null;
  guestEmail: string | null;
};

async function seedFixture(
  c: PoolClient,
  opts: {
    userId: string | null;
    currency: "BOB" | "USD";
    fx: string;
    lineTotals: string[];
    paidBob: string;
  },
): Promise<Fixture> {
  await c.query(
    `UPDATE payment_methods SET is_enabled = true WHERE code = 'qr_bob'`,
  );
  const guestEmail = opts.userId
    ? null
    : `g-${randomUUID().slice(0, 8)}@example.com`;
  const total = opts.lineTotals.reduce(
    (acc, value) => addDecimals(acc, value),
    "0.00",
  );
  const hash = createHash("sha256").update(randomUUID()).digest();
  const order = await c.query<{ id: string }>(
    `INSERT INTO orders (
       user_id, guest_email, buyer_type, access_token_hash, status,
       currency, subtotal, discount_total, total, expires_at,
       price_audience, fx_rate_to_bob
     ) VALUES (
       $1, $2, $3, $4, 'paid',
       $5, $6::numeric, 0, $6::numeric, now() + interval '20 minutes',
       'client', $7::numeric
     ) RETURNING id`,
    [
      opts.userId,
      guestEmail,
      opts.userId ? "customer" : "guest",
      hash,
      opts.currency,
      total,
      opts.fx,
    ],
  );
  const orderId = order.rows[0].id;
  const variantId = await seedVariant(c);
  const itemIds: string[] = [];
  for (const lineTotal of opts.lineTotals) {
    const item = await c.query<{ id: string }>(
      `INSERT INTO order_items (
         order_id, variant_id, product_title, variant_name, fulfillment_type,
         quantity, list_price, unit_price, line_total
       ) VALUES ($1, $2, 'P', 'v', 'own_stock', 1, $3::numeric, $3::numeric, $3::numeric)
       RETURNING id`,
      [orderId, variantId, lineTotal],
    );
    itemIds.push(item.rows[0].id);
  }
  const payment = await c.query<{ id: string }>(
    `INSERT INTO payments (
       order_id, method_code, status, currency, amount_expected,
       amount_received, amount_bob, confirmed_at
     ) VALUES ($1, 'qr_bob', 'confirmed', $2, $3::numeric, $3::numeric, $4::numeric, now())
     RETURNING id`,
    [orderId, opts.currency, total, opts.paidBob],
  );
  const conversation = await c.query<{ id: string }>(
    `INSERT INTO conversations (user_id, guest_email, order_id, topic, status)
     VALUES ($1, $2, $3, 'order_issue', 'open') RETURNING id`,
    [opts.userId, guestEmail, orderId],
  );
  const userEmail = opts.userId
    ? (
        await c.query<{ email: string }>(
          `SELECT email::text AS email FROM users WHERE id = $1`,
          [opts.userId],
        )
      ).rows[0].email
    : null;
  return {
    orderId,
    paymentId: payment.rows[0].id,
    itemIds,
    conversationId: conversation.rows[0].id,
    userEmail,
    guestEmail,
  };
}

function baseInput(fixture: Fixture, orderItemId: string): RequestRefundInput {
  return {
    conversationId: fixture.conversationId,
    orderId: fixture.orderId,
    orderItemId,
    reason: "no me sirvió",
    requestedByUserId: null,
  };
}

/** Los tests de concurrencia commitean: limpiar el pedido al terminar el test. */
async function cleanupCommitted(pool: Pool, orderId: string): Promise<void> {
  await pool.query(
    `DELETE FROM jobs WHERE payload->>'refundId' IN (
       SELECT id::text FROM refunds WHERE order_id = $1)`,
    [orderId],
  );
  await pool.query(`DELETE FROM refunds WHERE order_id = $1`, [orderId]);
  await pool.query(`DELETE FROM conversations WHERE order_id = $1`, [orderId]);
  await pool.query(`DELETE FROM payments WHERE order_id = $1`, [orderId]);
  await pool.query(`DELETE FROM order_items WHERE order_id = $1`, [orderId]);
  await pool.query(`DELETE FROM orders WHERE id = $1`, [orderId]);
}

const gated = !isHappyPathAvailable();

test(
  "AC-R-01: registrado USD → BOB con fx congelado, wallet y sin ledger",
  { skip: gated },
  async () => {
    const pool = await testPool();
    await withTestTransaction(pool, async (c) => {
      const userId = await seedUser(c);
      const fixture = await seedFixture(c, {
        userId,
        currency: "USD",
        fx: "6.960000",
        lineTotals: ["10.00"],
        paidBob: "69.60",
      });
      const result = await requestRefund(
        c,
        { ...baseInput(fixture, fixture.itemIds[0]), requestedByUserId: userId },
        released,
      );
      assert.equal(result.kind, "requested");

      const refund = await c.query<{
        amount_bob: string;
        destination: string;
        status: string;
        order_item_id: string;
        conversation_id: string;
        payment_id: string;
        requested_by: string;
        reason: string;
      }>(
        `SELECT amount_bob::text AS amount_bob, destination, status,
                order_item_id, conversation_id, payment_id, requested_by, reason
         FROM refunds WHERE id = $1`,
        [result.kind === "requested" ? result.refundId : ""],
      );
      const row = refund.rows[0];
      assert.equal(row.amount_bob, "69.60");
      assert.equal(row.destination, "wallet");
      assert.equal(row.status, "requested");
      assert.equal(row.order_item_id, fixture.itemIds[0]);
      assert.equal(row.conversation_id, fixture.conversationId);
      assert.equal(row.payment_id, fixture.paymentId);
      assert.equal(row.requested_by, userId);
      assert.equal(row.reason, "no me sirvió");

      const ledger = await c.query(
        `SELECT 1 FROM wallet_ledger WHERE refund_id = $1`,
        [result.kind === "requested" ? result.refundId : ""],
      );
      assert.equal(ledger.rowCount, 0);

      const job = await c.query<{ payload: Record<string, unknown> }>(
        `SELECT payload FROM jobs WHERE dedup_key = $1`,
        [`refund:${result.kind === "requested" ? result.refundId : ""}:requested`],
      );
      assert.equal(job.rowCount, 1);
      assert.equal(job.rows[0].payload.template, "pagos.refund_state");
      assert.equal(job.rows[0].payload.to, fixture.userEmail);
      assert.equal(job.rows[0].payload.status, "requested");
    });
  },
);

test(
  "AC-R-01/03: invitado → original_method, sin ledger, guestWhatsapp persistido",
  { skip: gated },
  async () => {
    const pool = await testPool();
    await withTestTransaction(pool, async (c) => {
      const fixture = await seedFixture(c, {
        userId: null,
        currency: "BOB",
        fx: "6.960000",
        lineTotals: ["20.00"],
        paidBob: "20.00",
      });
      const result = await requestRefund(
        c,
        {
          ...baseInput(fixture, fixture.itemIds[0]),
          guestWhatsapp: "+59171234567",
        },
        released,
      );
      assert.equal(result.kind, "requested");
      const refund = await c.query<{
        destination: string;
        guest_whatsapp: string | null;
        requested_by: string | null;
      }>(
        `SELECT destination, guest_whatsapp, requested_by FROM refunds WHERE id = $1`,
        [result.kind === "requested" ? result.refundId : ""],
      );
      assert.equal(refund.rows[0].destination, "original_method");
      assert.equal(refund.rows[0].guest_whatsapp, "+59171234567");
      assert.equal(refund.rows[0].requested_by, null);

      const ledger = await c.query(
        `SELECT 1 FROM wallet_ledger WHERE refund_id = $1`,
        [result.kind === "requested" ? result.refundId : ""],
      );
      assert.equal(ledger.rowCount, 0);
      const job = await c.query<{ payload: Record<string, unknown> }>(
        `SELECT payload FROM jobs WHERE dedup_key = $1`,
        [`refund:${result.kind === "requested" ? result.refundId : ""}:requested`],
      );
      assert.equal(job.rows[0].payload.to, fixture.guestEmail);
    });
  },
);

test(
  "AC-R-03: guestWhatsapp de un registrado ⇒ 422 sin fila",
  { skip: gated },
  async () => {
    const pool = await testPool();
    await withTestTransaction(pool, async (c) => {
      const userId = await seedUser(c);
      const fixture = await seedFixture(c, {
        userId,
        currency: "BOB",
        fx: "6.960000",
        lineTotals: ["10.00"],
        paidBob: "10.00",
      });
      await assert.rejects(
        () =>
          requestRefund(
            c,
            {
              ...baseInput(fixture, fixture.itemIds[0]),
              requestedByUserId: userId,
              guestWhatsapp: "+59171234567",
            },
            released,
          ),
        (err: unknown) =>
          err instanceof BusinessError && err.code === REFUND_REQUEST_INVALID,
      );
      const count = await c.query(`SELECT 1 FROM refunds WHERE order_id = $1`, [
        fixture.orderId,
      ]);
      assert.equal(count.rowCount, 0);
    });
  },
);

test(
  "AC-R-02: idempotente por conversación + ítem (2 llamadas ⇒ 1 fila)",
  { skip: gated },
  async () => {
    const pool = await testPool();
    await withTestTransaction(pool, async (c) => {
      const fixture = await seedFixture(c, {
        userId: null,
        currency: "BOB",
        fx: "6.960000",
        lineTotals: ["15.00"],
        paidBob: "15.00",
      });
      const first = await requestRefund(
        c,
        baseInput(fixture, fixture.itemIds[0]),
        released,
      );
      const second = await requestRefund(
        c,
        baseInput(fixture, fixture.itemIds[0]),
        released,
      );
      assert.equal(first.kind, "requested");
      assert.equal(second.kind, "requested");
      if (first.kind === "requested" && second.kind === "requested") {
        assert.equal(second.refundId, first.refundId);
      }
      const rows = await c.query(`SELECT 1 FROM refunds WHERE order_id = $1`, [
        fixture.orderId,
      ]);
      assert.equal(rows.rowCount, 1);
    });
  },
);

test(
  "AC-R-02: un rejected previo del ítem permite reintentar",
  { skip: gated },
  async () => {
    const pool = await testPool();
    await withTestTransaction(pool, async (c) => {
      const fixture = await seedFixture(c, {
        userId: null,
        currency: "BOB",
        fx: "6.960000",
        lineTotals: ["12.00"],
        paidBob: "12.00",
      });
      await c.query(
        `INSERT INTO refunds (
           order_id, payment_id, order_item_id, conversation_id, amount_bob,
           destination, status, reason
         ) VALUES ($1, $2, $3, $4, 12.00, 'original_method', 'rejected', 'nope')`,
        [
          fixture.orderId,
          fixture.paymentId,
          fixture.itemIds[0],
          fixture.conversationId,
        ],
      );
      const result = await requestRefund(
        c,
        baseInput(fixture, fixture.itemIds[0]),
        released,
      );
      assert.equal(result.kind, "requested");
      const rows = await c.query<{ status: string }>(
        `SELECT status FROM refunds WHERE order_id = $1 ORDER BY created_at, id`,
        [fixture.orderId],
      );
      assert.deepEqual(
        rows.rows.map((row) => row.status),
        ["rejected", "requested"],
      );
    });
  },
);

test(
  "AC-R-01/21: dos ítems del mismo pedido ⇒ 2 solicitudes con monto por línea",
  { skip: gated },
  async () => {
    const pool = await testPool();
    await withTestTransaction(pool, async (c) => {
      const fixture = await seedFixture(c, {
        userId: null,
        currency: "BOB",
        fx: "6.960000",
        lineTotals: ["10.00", "20.00"],
        paidBob: "30.00",
      });
      const first = await requestRefund(
        c,
        baseInput(fixture, fixture.itemIds[0]),
        released,
      );
      const second = await requestRefund(
        c,
        baseInput(fixture, fixture.itemIds[1]),
        released,
      );
      assert.equal(first.kind, "requested");
      assert.equal(second.kind, "requested");
      const rows = await c.query<{ order_item_id: string; amount_bob: string }>(
        `SELECT order_item_id, amount_bob::text AS amount_bob
         FROM refunds WHERE order_id = $1 ORDER BY created_at, id`,
        [fixture.orderId],
      );
      assert.equal(rows.rowCount, 2);
      const byItem = new Map(
        rows.rows.map((row) => [row.order_item_id, row.amount_bob]),
      );
      assert.equal(byItem.get(fixture.itemIds[0]), "10.00");
      assert.equal(byItem.get(fixture.itemIds[1]), "20.00");
    });
  },
);

test(
  "AC-R-04b: activa del mismo ítem en otra conversación ⇒ 409",
  { skip: gated },
  async () => {
    const pool = await testPool();
    await withTestTransaction(pool, async (c) => {
      const fixture = await seedFixture(c, {
        userId: null,
        currency: "BOB",
        fx: "6.960000",
        lineTotals: ["10.00"],
        paidBob: "10.00",
      });
      await requestRefund(c, baseInput(fixture, fixture.itemIds[0]), released);
      await c.query(`UPDATE conversations SET status = 'closed' WHERE id = $1`, [
        fixture.conversationId,
      ]);
      const other = await c.query<{ id: string }>(
        `INSERT INTO conversations (guest_email, order_id, topic, status)
         VALUES ($1, $2, 'order_issue', 'open') RETURNING id`,
        [fixture.guestEmail, fixture.orderId],
      );
      await assert.rejects(
        () =>
          requestRefund(
            c,
            {
              ...baseInput(fixture, fixture.itemIds[0]),
              conversationId: other.rows[0].id,
            },
            released,
          ),
        (err: unknown) =>
          err instanceof BusinessError && err.code === REFUND_ITEM_ALREADY_ACTIVE,
      );
    });
  },
);

test(
  "AC-R-08: línea agotada ⇒ REFUND_EXCEEDS_ITEM_PAID sin fila nueva",
  { skip: gated },
  async () => {
    const pool = await testPool();
    await withTestTransaction(pool, async (c) => {
      const admin = await seedUser(c, "admin");
      const fixture = await seedFixture(c, {
        userId: null,
        currency: "BOB",
        fx: "6.960000",
        lineTotals: ["10.00"],
        paidBob: "10.00",
      });
      await c.query(
        `INSERT INTO refunds (
           order_id, payment_id, order_item_id, conversation_id, amount_bob,
           destination, status, processed_by, processed_at
         ) VALUES ($1, $2, $3, NULL, 10.00, 'original_method', 'done', $4, now())`,
        [fixture.orderId, fixture.paymentId, fixture.itemIds[0], admin],
      );
      await assert.rejects(
        () => requestRefund(c, baseInput(fixture, fixture.itemIds[0]), released),
        (err: unknown) =>
          err instanceof BusinessError && err.code === REFUND_EXCEEDS_ITEM_PAID,
      );
      const rows = await c.query(`SELECT 1 FROM refunds WHERE order_id = $1`, [
        fixture.orderId,
      ]);
      assert.equal(rows.rowCount, 1);
    });
  },
);

test(
  "AC-R-01: orderItemId de otro pedido ⇒ REFUND_ITEM_NOT_IN_ORDER y 0 filas",
  { skip: gated },
  async () => {
    const pool = await testPool();
    await withTestTransaction(pool, async (c) => {
      const fixture = await seedFixture(c, {
        userId: null,
        currency: "BOB",
        fx: "6.960000",
        lineTotals: ["10.00"],
        paidBob: "10.00",
      });
      const other = await seedFixture(c, {
        userId: null,
        currency: "BOB",
        fx: "6.960000",
        lineTotals: ["5.00"],
        paidBob: "5.00",
      });
      await assert.rejects(
        () => requestRefund(c, baseInput(fixture, other.itemIds[0]), released),
        (err: unknown) =>
          err instanceof BusinessError &&
          err.code === REFUND_ITEM_NOT_IN_ORDER,
      );
      const rows = await c.query(`SELECT 1 FROM refunds WHERE order_id = $1`, [
        fixture.orderId,
      ]);
      assert.equal(rows.rowCount, 0);
    });
  },
);

test(
  "AC-R-04: `amount` extra en el input se ignora (allowlist)",
  { skip: gated },
  async () => {
    const pool = await testPool();
    await withTestTransaction(pool, async (c) => {
      const fixture = await seedFixture(c, {
        userId: null,
        currency: "BOB",
        fx: "6.960000",
        lineTotals: ["25.00"],
        paidBob: "25.00",
      });
      const sneaky: RequestRefundInput & {
        amount: string;
        destination: string;
        status: string;
      } = {
        ...baseInput(fixture, fixture.itemIds[0]),
        amount: "0.01",
        destination: "wallet",
        status: "done",
      };
      const result = await requestRefund(c, sneaky, released);
      assert.equal(result.kind, "requested");
      const row = await c.query<{ amount_bob: string; destination: string }>(
        `SELECT amount_bob::text AS amount_bob, destination FROM refunds WHERE id = $1`,
        [result.kind === "requested" ? result.refundId : ""],
      );
      assert.equal(row.rows[0].amount_bob, "25.00");
      assert.equal(row.rows[0].destination, "original_method");
    });
  },
);

test(
  "AC-R-24: pedido no liberado ⇒ REFUND_ORDER_NOT_RELEASED y 0 filas",
  { skip: gated },
  async () => {
    const pool = await testPool();
    await withTestTransaction(pool, async (c) => {
      const fixture = await seedFixture(c, {
        userId: null,
        currency: "BOB",
        fx: "6.960000",
        lineTotals: ["10.00"],
        paidBob: "10.00",
      });
      await assert.rejects(
        () =>
          requestRefund(
            c,
            baseInput(fixture, fixture.itemIds[0]),
            notReleased,
          ),
        (err: unknown) => err instanceof BusinessError && err.code === "REFUND_ORDER_NOT_RELEASED",
      );
      const rows = await c.query(`SELECT 1 FROM refunds WHERE order_id = $1`, [
        fixture.orderId,
      ]);
      assert.equal(rows.rowCount, 0);
      const jobs = await c.query(
        `SELECT 1 FROM jobs WHERE payload->>'to' = $1`,
        [fixture.guestEmail],
      );
      assert.equal(jobs.rowCount, 0);
    });
  },
);

test(
  "AC-R-02/04b: 2 solicitudes paralelas del mismo ítem ⇒ 1 fila y mismo refundId",
  { skip: gated },
  async (t) => {
    const pool = await testPool();
    const setup = await pool.connect();
    let fixture: Fixture;
    try {
      await setup.query("BEGIN");
      fixture = await seedFixture(setup, {
        userId: null,
        currency: "BOB",
        fx: "6.960000",
        lineTotals: ["18.00"],
        paidBob: "18.00",
      });
      await setup.query("COMMIT");
    } catch (e) {
      await setup.query("ROLLBACK");
      throw e;
    } finally {
      setup.release();
    }
    t.after(async () => {
      await cleanupCommitted(pool, fixture.orderId);
    });

    const run = async () => {
      const c = await pool.connect();
      try {
        await c.query("BEGIN");
        const result = await requestRefund(
          c,
          baseInput(fixture, fixture.itemIds[0]),
          released,
        );
        await c.query("COMMIT");
        return result;
      } catch (err) {
        await c.query("ROLLBACK");
        throw err;
      } finally {
        c.release();
      }
    };
    const [a, b] = await Promise.all([run(), run()]);
    assert.equal(a.kind, "requested");
    assert.equal(b.kind, "requested");
    if (a.kind === "requested" && b.kind === "requested") {
      assert.equal(b.refundId, a.refundId);
    }
    const check = await pool.connect();
    try {
      const rows = await check.query<{ id: string }>(
        `SELECT id FROM refunds WHERE order_id = $1`,
        [fixture.orderId],
      );
      assert.equal(rows.rowCount, 1);
      const jobs = await check.query(
        `SELECT 1 FROM jobs WHERE dedup_key = $1`,
        [`refund:${rows.rows[0].id}:requested`],
      );
      assert.equal(jobs.rowCount, 1);
    } finally {
      check.release();
    }
  },
);

test(
  "AC-R-04b: 2 solicitudes paralelas de ítems distintos ⇒ 2 filas",
  { skip: gated },
  async (t) => {
    const pool = await testPool();
    const setup = await pool.connect();
    let fixture: Fixture;
    try {
      await setup.query("BEGIN");
      fixture = await seedFixture(setup, {
        userId: null,
        currency: "BOB",
        fx: "6.960000",
        lineTotals: ["7.00", "9.00"],
        paidBob: "16.00",
      });
      await setup.query("COMMIT");
    } catch (e) {
      await setup.query("ROLLBACK");
      throw e;
    } finally {
      setup.release();
    }
    t.after(async () => {
      await cleanupCommitted(pool, fixture.orderId);
    });

    const run = async (orderItemId: string) => {
      const c = await pool.connect();
      try {
        await c.query("BEGIN");
        const result = await requestRefund(
          c,
          baseInput(fixture, orderItemId),
          released,
        );
        await c.query("COMMIT");
        return result;
      } catch (err) {
        await c.query("ROLLBACK");
        throw err;
      } finally {
        c.release();
      }
    };
    const [a, b] = await Promise.all([
      run(fixture.itemIds[0]),
      run(fixture.itemIds[1]),
    ]);
    assert.equal(a.kind, "requested");
    assert.equal(b.kind, "requested");
    if (a.kind === "requested" && b.kind === "requested") {
      assert.notEqual(a.refundId, b.refundId);
    }
    const check = await pool.connect();
    try {
      const rows = await check.query<{ amount_bob: string }>(
        `SELECT amount_bob::text AS amount_bob FROM refunds
         WHERE order_id = $1 ORDER BY amount_bob`,
        [fixture.orderId],
      );
      assert.deepEqual(
        rows.rows.map((row) => row.amount_bob),
        ["7.00", "9.00"],
      );
    } finally {
      check.release();
    }
  },
);

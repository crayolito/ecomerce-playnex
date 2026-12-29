/**
 * U3/U4 — aprobación (wallet|original_method), recuperación de fallo parcial,
 * `adminMarkRefundDone` ampliado y `createRefund` por ítem con reutilización.
 */
import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { after, test } from "node:test";
import type { Pool, PoolClient } from "pg";
import { z } from "zod";
import {
  ensureSchemaOnce,
  isHappyPathAvailable,
  openHarnessPool,
  resolveTestDatabaseUrl,
  withTestTransaction,
} from "../../scripts/pg-test-harness.mjs";
import {
  REFUND_ACTION_NOT_ALLOWED,
  REFUND_ALREADY_PROCESSED,
  REFUND_ITEM_NOT_IN_ORDER,
  REFUND_NOT_FOUND,
  REFUND_REJECT_REASON_REQUIRED,
  FORBIDDEN,
  UNAUTHENTICATED,
  VALIDATION_FAILED,
} from "../../src/lib/errors/codes.ts";
import { BusinessError } from "../../src/lib/errors/problem.ts";
import {
  runAdminMutation,
  type AdminDeps,
} from "../../src/features/admin/data/admin-mutation.ts";
import { addDecimals } from "../../src/features/payments/lib/refund-state.ts";
import { approveRefundRequest } from "../../src/features/payments/lib/approve-refund.ts";
import {
  adminMarkRefundDone,
  createRefund,
} from "../../src/features/payments/lib/refunds.ts";
import { requestRefund } from "../../src/features/payments/lib/request-refund.ts";
import { rejectRefundRequest } from "../../src/features/payments/lib/reject-refund.ts";
import type { OrderReleasePort } from "../../src/features/payments/ports/order-release-port.ts";

const released: OrderReleasePort = { isReleasedForRefund: async () => true };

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
  const row = await c.query<{ id: string }>(
    `INSERT INTO users (email, password_hash, role) VALUES ($1,'x',$2) RETURNING id`,
    [`a-${randomUUID().slice(0, 8)}@example.com`, role],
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
    currency?: "BOB" | "USD";
    fx?: string;
    lineTotals: string[];
    paidBob: string;
  },
): Promise<Fixture> {
  const currency = opts.currency ?? "BOB";
  const fx = opts.fx ?? "6.960000";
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
      currency,
      total,
      fx,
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
    [orderId, currency, total, opts.paidBob],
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

async function seedRequested(
  c: PoolClient,
  fixture: Fixture,
  opts: {
    itemIndex?: number;
    requestedByUserId: string | null;
    reason?: string | null;
  },
): Promise<string> {
  const result = await requestRefund(
    c,
    {
      conversationId: fixture.conversationId,
      orderId: fixture.orderId,
      orderItemId: fixture.itemIds[opts.itemIndex ?? 0],
      reason: opts.reason ?? null,
      requestedByUserId: opts.requestedByUserId,
    },
    released,
  );
  assert.equal(result.kind, "requested");
  if (result.kind !== "requested") throw new Error("sin refundId");
  return result.refundId;
}

const gated = !isHappyPathAvailable();

test(
  "AC-R-05: wallet → done, ledger idempotente, audit y job en la misma TX",
  { skip: gated },
  async () => {
    const pool = await testPool();
    await withTestTransaction(pool, async (c) => {
      const userId = await seedUser(c);
      const fixture = await seedFixture(c, {
        userId,
        currency: "USD",
        lineTotals: ["10.00"],
        paidBob: "69.60",
      });
      const refundId = await seedRequested(c, fixture, {
        requestedByUserId: userId,
      });

      const result = await approveRefundRequest(c, {
        refundId,
        actorUserId: userId,
        destination: "wallet",
        ip: "127.0.0.1",
      });
      assert.equal(result.status, "done");
      assert.equal(result.destination, "wallet");
      assert.equal(result.credited, true);
      assert.equal(result.amountBob, "69.60");

      const refund = await c.query<{
        status: string;
        destination: string;
        approved_by: string;
        approved_at: string | null;
        processed_at: string | null;
      }>(
        `SELECT status, destination, approved_by,
                approved_at::text AS approved_at, processed_at::text AS processed_at
         FROM refunds WHERE id = $1`,
        [refundId],
      );
      assert.equal(refund.rows[0].status, "done");
      assert.equal(refund.rows[0].destination, "wallet");
      assert.equal(refund.rows[0].approved_by, userId);
      assert.ok(refund.rows[0].approved_at);
      assert.ok(refund.rows[0].processed_at);

      const ledger = await c.query<{ amount: string; idempotency_key: string }>(
        `SELECT amount_usd::text AS amount, idempotency_key
         FROM wallet_ledger WHERE refund_id = $1`,
        [refundId],
      );
      assert.equal(ledger.rowCount, 1);
      assert.equal(ledger.rows[0].amount, "10.00");
      assert.equal(ledger.rows[0].idempotency_key, `refund:${refundId}`);

      const wallet = await c.query<{ balance: string }>(
        `SELECT balance_usd::text AS balance FROM wallets WHERE user_id = $1`,
        [userId],
      );
      assert.equal(wallet.rows[0].balance, "10.00");

      const audit = await c.query<{ action: string }>(
        `SELECT action FROM audit_log WHERE entity_type = 'refund' AND entity_id = $1`,
        [refundId],
      );
      assert.ok(audit.rows.some((row) => row.action === "refund.approve"));

      const job = await c.query(
        `SELECT 1 FROM jobs WHERE dedup_key = $1`,
        [`refund:${refundId}:done`],
      );
      assert.equal(job.rowCount, 1);
    });
  },
);

test(
  "AC-R-06: original_method → approved sin ledger (registrado e invitado)",
  { skip: gated },
  async () => {
    const pool = await testPool();
    await withTestTransaction(pool, async (c) => {
      const userId = await seedUser(c);
      const registered = await seedFixture(c, {
        userId,
        lineTotals: ["10.00"],
        paidBob: "10.00",
      });
      const registeredRefund = await seedRequested(c, registered, {
        requestedByUserId: userId,
      });
      const approved = await approveRefundRequest(c, {
        refundId: registeredRefund,
        actorUserId: userId,
        destination: "original_method",
        externalRef: "BANK-9",
        ip: null,
      });
      assert.equal(approved.status, "approved");
      assert.equal(approved.credited, false);
      const row = await c.query<{ status: string; destination: string; external_ref: string }>(
        `SELECT status, destination, external_ref FROM refunds WHERE id = $1`,
        [registeredRefund],
      );
      assert.equal(row.rows[0].status, "approved");
      assert.equal(row.rows[0].destination, "original_method");
      assert.equal(row.rows[0].external_ref, "BANK-9");
      const ledger = await c.query(
        `SELECT 1 FROM wallet_ledger WHERE refund_id = $1`,
        [registeredRefund],
      );
      assert.equal(ledger.rowCount, 0);

      const guest = await seedFixture(c, {
        userId: null,
        lineTotals: ["5.00"],
        paidBob: "5.00",
      });
      const guestRefund = await seedRequested(c, guest, {
        requestedByUserId: null,
      });
      const guestApproved = await approveRefundRequest(c, {
        refundId: guestRefund,
        actorUserId: userId,
        destination: "original_method",
        ip: null,
      });
      assert.equal(guestApproved.status, "approved");
      const guestLedger = await c.query(
        `SELECT 1 FROM wallet_ledger WHERE refund_id = $1`,
        [guestRefund],
      );
      assert.equal(guestLedger.rowCount, 0);
      const job = await c.query(
        `SELECT 1 FROM jobs WHERE dedup_key = $1`,
        [`refund:${guestRefund}:approved`],
      );
      assert.equal(job.rowCount, 1);
    });
  },
);

test(
  "AC-R-05/07: wallet sobre invitado ⇒ REFUND_ACTION_NOT_ALLOWED sin tocar la fila",
  { skip: gated },
  async () => {
    const pool = await testPool();
    await withTestTransaction(pool, async (c) => {
      const admin = await seedUser(c, "admin");
      const fixture = await seedFixture(c, {
        userId: null,
        lineTotals: ["5.00"],
        paidBob: "5.00",
      });
      const refundId = await seedRequested(c, fixture, {
        requestedByUserId: null,
      });
      await assert.rejects(
        () =>
          approveRefundRequest(c, {
            refundId,
            actorUserId: admin,
            destination: "wallet",
            ip: null,
          }),
        (err: unknown) =>
          err instanceof BusinessError &&
          err.code === REFUND_ACTION_NOT_ALLOWED,
      );
      const row = await c.query<{ status: string }>(
        `SELECT status FROM refunds WHERE id = $1`,
        [refundId],
      );
      assert.equal(row.rows[0].status, "requested");
      const ledger = await c.query(
        `SELECT 1 FROM wallet_ledger WHERE order_id = $1`,
        [fixture.orderId],
      );
      assert.equal(ledger.rowCount, 0);
    });
  },
);

test(
  "AC-R-07: destination inválido ⇒ VALIDATION_FAILED (422) antes de escribir",
  { skip: gated },
  async () => {
    const pool = await testPool();
    await withTestTransaction(pool, async (c) => {
      const userId = await seedUser(c);
      const fixture = await seedFixture(c, {
        userId,
        lineTotals: ["5.00"],
        paidBob: "5.00",
      });
      const refundId = await seedRequested(c, fixture, {
        requestedByUserId: userId,
      });
      // Robustez de frontera: el adapter HTTP puede mandar un string arbitrario.
      const raw = {
        refundId,
        actorUserId: userId,
        destination: "bank",
        ip: null,
      } as unknown as Parameters<typeof approveRefundRequest>[1];
      await assert.rejects(
        () => approveRefundRequest(c, raw),
        (err: unknown) =>
          err instanceof BusinessError && err.code === VALIDATION_FAILED,
      );
      const row = await c.query<{ status: string }>(
        `SELECT status FROM refunds WHERE id = $1`,
        [refundId],
      );
      assert.equal(row.rows[0].status, "requested");
    });
  },
);

test(
  "AC-R-17: refund inexistente ⇒ REFUND_NOT_FOUND",
  { skip: gated },
  async () => {
    const pool = await testPool();
    await withTestTransaction(pool, async (c) => {
      const admin = await seedUser(c, "admin");
      await assert.rejects(
        () =>
          approveRefundRequest(c, {
            refundId: randomUUID(),
            actorUserId: admin,
            destination: "wallet",
            ip: null,
          }),
        (err: unknown) =>
          err instanceof BusinessError && err.code === REFUND_NOT_FOUND,
      );
    });
  },
);

test(
  "AC-R-13: approve repetido ⇒ 409 sin segundo asiento",
  { skip: gated },
  async () => {
    const pool = await testPool();
    await withTestTransaction(pool, async (c) => {
      const userId = await seedUser(c);
      const fixture = await seedFixture(c, {
        userId,
        lineTotals: ["10.00"],
        paidBob: "10.00",
      });
      const refundId = await seedRequested(c, fixture, {
        requestedByUserId: userId,
      });
      await approveRefundRequest(c, {
        refundId,
        actorUserId: userId,
        destination: "wallet",
        ip: null,
      });
      await assert.rejects(
        () =>
          approveRefundRequest(c, {
            refundId,
            actorUserId: userId,
            destination: "wallet",
            ip: null,
          }),
        (err: unknown) =>
          err instanceof BusinessError &&
          err.code === REFUND_ALREADY_PROCESSED,
      );
      const ledger = await c.query(
        `SELECT 1 FROM wallet_ledger WHERE refund_id = $1`,
        [refundId],
      );
      assert.equal(ledger.rowCount, 1);
      const wallet = await c.query<{ balance: string }>(
        `SELECT balance_usd::text AS balance FROM wallets WHERE user_id = $1`,
        [userId],
      );
      assert.equal(wallet.rows[0].balance, "1.44");
    });
  },
);

test(
  "AC-R-15: fallo entre UPDATE refunds e INSERT ledger ⇒ rollback total",
  { skip: gated },
  async () => {
    const pool = await testPool();
    await withTestTransaction(pool, async (c) => {
      const admin = await seedUser(c, "admin");
      const userId = await seedUser(c);
      const fixture = await seedFixture(c, {
        userId,
        lineTotals: ["10.00"],
        paidBob: "10.00",
      });
      const refundId = await seedRequested(c, fixture, {
        requestedByUserId: userId,
      });
      await c.query(`INSERT INTO wallets (user_id, balance_usd) VALUES ($1, 0)`, [
        userId,
      ]);
      // Fuerza el fallo del INSERT del ledger (idempotency_key duplicada).
      await c.query(
        `INSERT INTO wallet_ledger (
           user_id, entry_type, amount_usd, order_id, idempotency_key, note, created_by
         ) VALUES ($1, 'admin_adjustment', 1.00, $2, $3, 'setup', $4)`,
        [userId, fixture.orderId, `refund:${refundId}`, admin],
      );
      await c.query("SAVEPOINT approve_partial");
      await assert.rejects(() =>
        approveRefundRequest(c, {
          refundId,
          actorUserId: admin,
          destination: "wallet",
          ip: null,
        }),
      );
      await c.query("ROLLBACK TO SAVEPOINT approve_partial");

      const row = await c.query<{ status: string }>(
        `SELECT status FROM refunds WHERE id = $1`,
        [refundId],
      );
      assert.equal(row.rows[0].status, "requested");
      const wallet = await c.query<{ balance: string }>(
        `SELECT balance_usd::text AS balance FROM wallets WHERE user_id = $1`,
        [userId],
      );
      assert.equal(wallet.rows[0].balance, "1.00");
    });
  },
);

test(
  "AC-R-06b: adminMarkRefundDone acepta approved → done y encola el job",
  { skip: gated },
  async () => {
    const pool = await testPool();
    await withTestTransaction(pool, async (c) => {
      const admin = await seedUser(c, "admin");
      const fixture = await seedFixture(c, {
        userId: null,
        lineTotals: ["8.00"],
        paidBob: "8.00",
      });
      const refundId = await seedRequested(c, fixture, {
        requestedByUserId: null,
      });
      await approveRefundRequest(c, {
        refundId,
        actorUserId: admin,
        destination: "original_method",
        ip: null,
      });
      const done = await adminMarkRefundDone(c, {
        refundId,
        adminUserId: admin,
        externalRef: "BANK-77",
        ip: "127.0.0.1",
      });
      assert.equal(done.alreadyDone, false);
      const row = await c.query<{ status: string; external_ref: string }>(
        `SELECT status, external_ref FROM refunds WHERE id = $1`,
        [refundId],
      );
      assert.equal(row.rows[0].status, "done");
      assert.equal(row.rows[0].external_ref, "BANK-77");
      const job = await c.query(
        `SELECT 1 FROM jobs WHERE dedup_key = $1`,
        [`refund:${refundId}:done`],
      );
      assert.equal(job.rowCount, 1);
      const again = await adminMarkRefundDone(c, {
        refundId,
        adminUserId: admin,
        externalRef: "BANK-77",
        ip: "127.0.0.1",
      });
      assert.equal(again.alreadyDone, true);
    });
  },
);

test(
  "AC-R-22: createRefund reutiliza requested → done con 1 asiento y sin fila nueva",
  { skip: gated },
  async () => {
    const pool = await testPool();
    await withTestTransaction(pool, async (c) => {
      const admin = await seedUser(c, "admin");
      const userId = await seedUser(c);
      const fixture = await seedFixture(c, {
        userId,
        lineTotals: ["10.00", "20.00"],
        paidBob: "30.00",
      });
      const refundId = await seedRequested(c, fixture, {
        itemIndex: 0,
        requestedByUserId: userId,
      });
      const result = await createRefund(c, {
        orderId: fixture.orderId,
        paymentId: fixture.paymentId,
        requestedBy: admin,
      });
      assert.equal(result.status, "done");
      assert.equal(result.amountBob, "30.00");
      const orderRefunds = await c.query<{ id: string }>(
        `SELECT id FROM refunds WHERE order_id = $1`,
        [fixture.orderId],
      );
      assert.ok(
        orderRefunds.rows.some((row) => row.id === result.refundId),
        "el refund devuelto pertenece al pedido",
      );

      const rows = await c.query<{
        id: string;
        status: string;
        order_item_id: string;
        amount_bob: string;
      }>(
        `SELECT id, status, order_item_id, amount_bob::text AS amount_bob
         FROM refunds WHERE order_id = $1 ORDER BY amount_bob`,
        [fixture.orderId],
      );
      assert.equal(rows.rowCount, 2);
      assert.deepEqual(
        rows.rows.map((row) => row.status),
        ["done", "done"],
      );
      assert.equal(rows.rows[0].id, refundId);

      const ledger = await c.query<{ amount: string }>(
        `SELECT amount_usd::text AS amount FROM wallet_ledger WHERE refund_id = $1`,
        [refundId],
      );
      assert.equal(ledger.rowCount, 1);
      assert.equal(ledger.rows[0].amount, "1.44");

      const wallet = await c.query<{ balance: string }>(
        `SELECT balance_usd::text AS balance FROM wallets WHERE user_id = $1`,
        [userId],
      );
      assert.equal(wallet.rows[0].balance, "4.31");

      const audit = await c.query<{ actor_type: string }>(
        `SELECT actor_type FROM audit_log
         WHERE action = 'refund.done' AND entity_id = $1`,
        [refundId],
      );
      assert.equal(audit.rowCount, 1);
      assert.equal(audit.rows[0].actor_type, "system");
    });
  },
);

test(
  "AC-R-22: createRefund approved → done sin ledger y sin doble crédito",
  { skip: gated },
  async () => {
    const pool = await testPool();
    await withTestTransaction(pool, async (c) => {
      const admin = await seedUser(c, "admin");
      const userId = await seedUser(c);
      const fixture = await seedFixture(c, {
        userId,
        lineTotals: ["10.00"],
        paidBob: "10.00",
      });
      const refundId = await seedRequested(c, fixture, {
        requestedByUserId: userId,
      });
      await approveRefundRequest(c, {
        refundId,
        actorUserId: admin,
        destination: "original_method",
        ip: null,
      });
      const result = await createRefund(c, {
        orderId: fixture.orderId,
        paymentId: fixture.paymentId,
        requestedBy: admin,
      });
      assert.equal(result.refundId, refundId);
      assert.equal(result.status, "done");
      const ledger = await c.query(
        `SELECT 1 FROM wallet_ledger WHERE order_id = $1`,
        [fixture.orderId],
      );
      assert.equal(ledger.rowCount, 0);
      const rows = await c.query(`SELECT 1 FROM refunds WHERE order_id = $1`, [
        fixture.orderId,
      ]);
      assert.equal(rows.rowCount, 1);
    });
  },
);

test(
  "AC-R-22: createRefund sin filas ⇒ una done por ítem con Σ = pagado",
  { skip: gated },
  async () => {
    const pool = await testPool();
    await withTestTransaction(pool, async (c) => {
      const admin = await seedUser(c, "admin");
      const userId = await seedUser(c);
      const fixture = await seedFixture(c, {
        userId,
        lineTotals: ["10.00", "20.00"],
        paidBob: "30.00",
      });
      const result = await createRefund(c, {
        orderId: fixture.orderId,
        paymentId: fixture.paymentId,
        requestedBy: admin,
      });
      assert.equal(result.status, "done");
      assert.equal(result.amountBob, "30.00");
      const rows = await c.query<{ amount_bob: string }>(
        `SELECT amount_bob::text AS amount_bob FROM refunds
         WHERE order_id = $1 ORDER BY amount_bob`,
        [fixture.orderId],
      );
      assert.deepEqual(
        rows.rows.map((row) => row.amount_bob),
        ["10.00", "20.00"],
      );
      const ledger = await c.query<{ total: string }>(
        `SELECT COALESCE(SUM(amount_usd), 0)::text AS total FROM wallet_ledger
         WHERE entry_type = 'refund_credit' AND user_id = $1`,
        [userId],
      );
      assert.equal(ledger.rows[0].total, "4.31");
      const wallet = await c.query<{ balance: string }>(
        `SELECT balance_usd::text AS balance FROM wallets WHERE user_id = $1`,
        [userId],
      );
      assert.equal(wallet.rows[0].balance, "4.31");
      const jobs = await c.query(
        `SELECT 1 FROM jobs WHERE dedup_key LIKE 'refund:%:done'`,
      );
      assert.equal(jobs.rowCount, 2);

      const again = await createRefund(c, {
        orderId: fixture.orderId,
        paymentId: fixture.paymentId,
        requestedBy: admin,
      });
      assert.equal(again.status, "done");
      const rowsAgain = await c.query(`SELECT 1 FROM refunds WHERE order_id = $1`, [
        fixture.orderId,
      ]);
      assert.equal(rowsAgain.rowCount, 2);
      const ledgerAgain = await c.query<{ total: string }>(
        `SELECT COALESCE(SUM(amount_usd), 0)::text AS total FROM wallet_ledger
         WHERE entry_type = 'refund_credit' AND user_id = $1`,
        [userId],
      );
      assert.equal(ledgerAgain.rows[0].total, "4.31");
    });
  },
);

test(
  "AC-R-12: dos approve wallet en paralelo ⇒ 1 asiento, un éxito y un 409",
  { skip: gated },
  async () => {
    const pool = await testPool();
    const setup = await pool.connect();
    let refundId: string;
    let userId: string;
    let orderId: string;
    try {
      await setup.query("BEGIN");
      userId = await seedUser(setup);
      const fixture = await seedFixture(setup, {
        userId,
        lineTotals: ["10.00"],
        paidBob: "10.00",
      });
      orderId = fixture.orderId;
      refundId = await seedRequested(setup, fixture, {
        requestedByUserId: userId,
      });
      await setup.query("COMMIT");
    } catch (e) {
      await setup.query("ROLLBACK");
      throw e;
    } finally {
      setup.release();
    }

    const run = async () => {
      const c = await pool.connect();
      try {
        await c.query("BEGIN");
        const result = await approveRefundRequest(c, {
          refundId,
          actorUserId: userId,
          destination: "wallet",
          ip: null,
        });
        await c.query("COMMIT");
        return { ok: true as const, result };
      } catch (err) {
        await c.query("ROLLBACK");
        return { ok: false as const, err };
      } finally {
        c.release();
      }
    };
    const [a, b] = await Promise.all([run(), run()]);
    assert.equal([a, b].filter((x) => x.ok).length, 1);
    const failure = [a, b].find((x) => !x.ok);
    assert.ok(failure && !failure.ok);
    if (failure && !failure.ok) {
      assert.ok(
        failure.err instanceof BusinessError &&
          failure.err.code === REFUND_ALREADY_PROCESSED,
      );
    }

    const check = await pool.connect();
    try {
      const ledger = await check.query<{ n: number; total: string }>(
        `SELECT count(*)::int AS n, COALESCE(SUM(amount_usd), 0)::text AS total
         FROM wallet_ledger WHERE refund_id = $1`,
        [refundId],
      );
      assert.equal(ledger.rows[0].n, 1);
      assert.equal(ledger.rows[0].total, "1.44");
      const refund = await check.query<{ amount_bob: string; amount_usd: string }>(
        `SELECT amount_bob::text AS amount_bob, amount_usd::text AS amount_usd FROM refunds WHERE id = $1`,
        [refundId],
      );
      assert.equal(refund.rows[0].amount_bob, "10.00");
      assert.equal(refund.rows[0].amount_usd, ledger.rows[0].total);
    } finally {
      check.release();
      // Limpieza de la fila commiteada: el ledger es append-only, así que se
      // desactiva su trigger SOLO para borrar lo que creó esta prueba.
      await pool.query(`DELETE FROM jobs WHERE payload->>'refundId' = $1`, [
        refundId,
      ]);
      await pool.query(
        `ALTER TABLE wallet_ledger DISABLE TRIGGER trg_wallet_ledger_append_only`,
      );
      try {
        await pool.query(`DELETE FROM wallet_ledger WHERE refund_id = $1`, [
          refundId,
        ]);
      } finally {
        await pool.query(
          `ALTER TABLE wallet_ledger ENABLE TRIGGER trg_wallet_ledger_append_only`,
        );
      }
      await pool.query(`DELETE FROM refunds WHERE id = $1`, [refundId]);
      await pool.query(`DELETE FROM conversations WHERE order_id = $1`, [orderId]);
      await pool.query(`DELETE FROM payments WHERE order_id = $1`, [orderId]);
      await pool.query(`DELETE FROM order_items WHERE order_id = $1`, [orderId]);
      await pool.query(`DELETE FROM orders WHERE id = $1`, [orderId]);
      await pool.query(`DELETE FROM wallets WHERE user_id = $1`, [userId]);
    }
  },
);

test(
  "AC-R-10/11: rechazo deja rejected + audit con motivo + job refund:<id>:rejected",
  { skip: gated },
  async () => {
    const pool = await testPool();
    await withTestTransaction(pool, async (c) => {
      const admin = await seedUser(c, "admin");
      const fixture = await seedFixture(c, {
        userId: null,
        lineTotals: ["7.00"],
        paidBob: "7.00",
      });
      const refundId = await seedRequested(c, fixture, {
        requestedByUserId: null,
      });

      const result = await rejectRefundRequest(c, {
        refundId,
        actorUserId: admin,
        reason: "  comprobante inválido  ",
        ip: "127.0.0.1",
      });
      assert.equal(result.status, "rejected");
      assert.equal(result.amountBob, "7.00");

      const row = await c.query<{
        status: string;
        processed_by: string;
        processed_at: string | null;
      }>(
        `SELECT status, processed_by, processed_at::text AS processed_at
         FROM refunds WHERE id = $1`,
        [refundId],
      );
      assert.equal(row.rows[0].status, "rejected");
      assert.equal(row.rows[0].processed_by, admin);
      assert.ok(row.rows[0].processed_at);

      const audit = await c.query<{ before: unknown; after: { reason: string } }>(
        `SELECT before, after FROM audit_log
         WHERE action = 'refund.reject' AND entity_id = $1`,
        [refundId],
      );
      assert.equal(audit.rowCount, 1);
      assert.deepEqual(audit.rows[0].before, { status: "requested" });
      assert.equal(audit.rows[0].after.reason, "comprobante inválido");

      const job = await c.query(
        `SELECT 1 FROM jobs WHERE dedup_key = $1`,
        [`refund:${refundId}:rejected`],
      );
      assert.equal(job.rowCount, 1);
    });
  },
);

test(
  "AC-R-10: motivo vacío o de 301 caracteres ⇒ REFUND_REJECT_REASON_REQUIRED",
  { skip: gated },
  async () => {
    const pool = await testPool();
    await withTestTransaction(pool, async (c) => {
      const admin = await seedUser(c, "admin");
      const fixture = await seedFixture(c, {
        userId: null,
        lineTotals: ["4.00", "3.00"],
        paidBob: "7.00",
      });
      const first = await seedRequested(c, fixture, {
        itemIndex: 0,
        requestedByUserId: null,
      });
      const second = await seedRequested(c, fixture, {
        itemIndex: 1,
        requestedByUserId: null,
      });

      for (const [refundId, reason] of [
        [first, "   "],
        [second, "x".repeat(301)],
      ] as const) {
        await assert.rejects(
          () =>
            rejectRefundRequest(c, {
              refundId,
              actorUserId: admin,
              reason,
              ip: null,
            }),
          (err: unknown) =>
            err instanceof BusinessError &&
            err.code === REFUND_REJECT_REASON_REQUIRED,
        );
      }
      const rows = await c.query<{ status: string }>(
        `SELECT status FROM refunds WHERE id = ANY($1::uuid[])`,
        [[first, second]],
      );
      assert.deepEqual(
        rows.rows.map((row) => row.status),
        ["requested", "requested"],
      );
    });
  },
);

test(
  "AC-R-11: rechazar un refund ya done ⇒ REFUND_ALREADY_PROCESSED",
  { skip: gated },
  async () => {
    const pool = await testPool();
    await withTestTransaction(pool, async (c) => {
      const userId = await seedUser(c);
      const admin = await seedUser(c, "admin");
      const fixture = await seedFixture(c, {
        userId,
        lineTotals: ["6.00"],
        paidBob: "6.00",
      });
      const refundId = await seedRequested(c, fixture, {
        requestedByUserId: userId,
      });
      await approveRefundRequest(c, {
        refundId,
        actorUserId: admin,
        destination: "wallet",
        ip: null,
      });

      await assert.rejects(
        () =>
          rejectRefundRequest(c, {
            refundId,
            actorUserId: admin,
            reason: "tarde",
            ip: null,
          }),
        (err: unknown) =>
          err instanceof BusinessError &&
          err.code === REFUND_ALREADY_PROCESSED,
      );
      const row = await c.query<{ status: string }>(
        `SELECT status FROM refunds WHERE id = $1`,
        [refundId],
      );
      assert.equal(row.rows[0].status, "done");
    });
  },
);

test(
  "AC-R-13: el rechazo libera el ítem y una nueva solicitud pasa",
  { skip: gated },
  async () => {
    const pool = await testPool();
    await withTestTransaction(pool, async (c) => {
      const admin = await seedUser(c, "admin");
      const fixture = await seedFixture(c, {
        userId: null,
        lineTotals: ["9.00"],
        paidBob: "9.00",
      });
      const refundId = await seedRequested(c, fixture, {
        requestedByUserId: null,
      });
      await rejectRefundRequest(c, {
        refundId,
        actorUserId: admin,
        reason: "duplicado",
        ip: null,
      });

      const retry = await requestRefund(
        c,
        {
          conversationId: fixture.conversationId,
          orderId: fixture.orderId,
          orderItemId: fixture.itemIds[0],
          reason: "reintento",
          requestedByUserId: null,
        },
        released,
      );
      assert.equal(retry.kind, "requested");
      const rows = await c.query<{ status: string }>(
        `SELECT status FROM refunds WHERE order_item_id = $1 ORDER BY created_at, id`,
        [fixture.itemIds[0]],
      );
      assert.deepEqual(
        rows.rows.map((row) => row.status),
        ["rejected", "requested"],
      );
    });
  },
);

/** Deps mínimas: `runAdminMutation` abre TX con BEGIN/COMMIT → savepoints del test. */
function adminDeps(
  c: PoolClient,
  role: "admin" | "customer" | null,
  userId?: string,
): AdminDeps {
  const wrapper = {
    query: (text: string, params?: unknown[]) => {
      if (text === "BEGIN") return c.query("SAVEPOINT u5_security");
      if (text === "COMMIT") return c.query("RELEASE SAVEPOINT u5_security");
      if (text === "ROLLBACK") return c.query("ROLLBACK TO SAVEPOINT u5_security");
      return c.query(text, params);
    },
    release: () => {},
  };
  return {
    getSession: async () =>
      role === null ? null : { userId: userId ?? randomUUID(), role },
    getIp: async () => "127.0.0.1",
    pool: {
      connect: async () => wrapper,
      query: (text: string, params?: unknown[]) => c.query(text, params),
    } as unknown as AdminDeps["pool"],
    invalidate: () => {},
  };
}

const approveSpec = {
  action: "payments.refund.approve",
  entityType: "refund",
  invalidate: null,
  schema: z.object({
    refundId: z.string().uuid(),
    destination: z.enum(["wallet", "original_method"]),
  }),
};

test(
  "Seguridad: sin sesión ⇒ 401 y rol no admin ⇒ 403 sin ejecutar la mutación",
  { skip: gated },
  async () => {
    const pool = await testPool();
    await withTestTransaction(pool, async (c) => {
      let calls = 0;
      const mutate = async () => {
        calls += 1;
        return { entityId: null, before: null, after: null, data: null };
      };
      const raw = {
        refundId: randomUUID(),
        destination: "original_method",
      };

      const anonymous = await runAdminMutation(adminDeps(c, null), raw, {
        ...approveSpec,
        mutate,
      });
      assert.equal(anonymous.ok, false);
      if (anonymous.ok) return;
      assert.equal(anonymous.error.code, UNAUTHENTICATED);

      const customer = await runAdminMutation(adminDeps(c, "customer"), raw, {
        ...approveSpec,
        mutate,
      });
      assert.equal(customer.ok, false);
      if (customer.ok) return;
      assert.equal(customer.error.code, FORBIDDEN);
      assert.equal(calls, 0);
    });
  },
);

test(
  "Seguridad: refundId inexistente ⇒ REFUND_NOT_FOUND (404) sin filtrar datos",
  { skip: gated },
  async () => {
    const pool = await testPool();
    await withTestTransaction(pool, async (c) => {
      const admin = await seedUser(c, "admin");
      for (const call of [
        () =>
          approveRefundRequest(c, {
            refundId: randomUUID(),
            actorUserId: admin,
            destination: "original_method",
            ip: null,
          }),
        () =>
          rejectRefundRequest(c, {
            refundId: randomUUID(),
            actorUserId: admin,
            reason: "x",
            ip: null,
          }),
      ]) {
        await assert.rejects(
          call,
          (err: unknown) =>
            err instanceof BusinessError && err.code === REFUND_NOT_FOUND,
        );
      }
    });
  },
);

test(
  "Seguridad IDOR: orderItemId de otro pedido ⇒ REFUND_ITEM_NOT_IN_ORDER, sin fila nueva",
  { skip: gated },
  async () => {
    const pool = await testPool();
    await withTestTransaction(pool, async (c) => {
      const userId = await seedUser(c);
      const own = await seedFixture(c, {
        userId,
        lineTotals: ["5.00"],
        paidBob: "5.00",
      });
      const foreign = await seedFixture(c, {
        userId,
        lineTotals: ["5.00"],
        paidBob: "5.00",
      });

      await assert.rejects(
        () =>
          requestRefund(
            c,
            {
              conversationId: own.conversationId,
              orderId: own.orderId,
              orderItemId: foreign.itemIds[0],
              reason: "ajeno",
              requestedByUserId: userId,
            },
            released,
          ),
        (err: unknown) =>
          err instanceof BusinessError &&
          err.code === REFUND_ITEM_NOT_IN_ORDER,
      );
      const rows = await c.query(
        `SELECT 1 FROM refunds WHERE order_id = $1`,
        [own.orderId],
      );
      assert.equal(rows.rowCount, 0);
    });
  },
);

test(
  "Seguridad: campo extra en el body se ignora (no cambia el estado)",
  { skip: gated },
  async () => {
    const pool = await testPool();
    await withTestTransaction(pool, async (c) => {
      const userId = await seedUser(c);
      const fixture = await seedFixture(c, {
        userId,
        lineTotals: ["8.00"],
        paidBob: "8.00",
      });
      const refundId = await seedRequested(c, fixture, {
        requestedByUserId: userId,
      });
      const admin = await seedUser(c, "admin");

      const out = await runAdminMutation(
        adminDeps(c, "admin", admin),
        {
          refundId,
          destination: "original_method",
          status: "done",
          amountBob: "0.01",
          approved_by: admin,
        },
        {
          ...approveSpec,
          mutate: async (db, input, actor) => {
            const data = await approveRefundRequest(db, {
              refundId: input.refundId,
              actorUserId: actor.userId,
              destination: input.destination,
              ip: null,
            });
            return { entityId: data.refundId, before: null, after: null, data };
          },
        },
      );
      assert.equal(out.ok, true, JSON.stringify(out));

      const row = await c.query<{ status: string; approved_by: string }>(
        `SELECT status, approved_by FROM refunds WHERE id = $1`,
        [refundId],
      );
      assert.equal(row.rows[0].status, "approved");
      assert.equal(row.rows[0].approved_by, admin);
    });
  },
);

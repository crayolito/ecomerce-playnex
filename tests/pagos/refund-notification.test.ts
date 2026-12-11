/**
 * AC-R-10b/10c: outbox de estado del reembolso en `jobs` (misma TX, dedup por
 * `refund:<id>:<status>`, payload sin motivo interno ni tokens).
 *
 * El consumo lo hace el worker de Checkout (`runRefundEmailTick`) con la
 * plantilla `pagos.refund_state`; acá se fija el contrato del outbox.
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
import { approveRefundRequest } from "../../src/features/payments/lib/approve-refund.ts";
import {
  adminMarkRefundDone,
} from "../../src/features/payments/lib/refunds.ts";
import {
  enqueueRefundStateJob,
  refundStateDedupKey,
} from "../../src/features/payments/lib/refund-notification.ts";
import { rejectRefundRequest } from "../../src/features/payments/lib/reject-refund.ts";
import { requestRefund } from "../../src/features/payments/lib/request-refund.ts";
import type { OrderReleasePort } from "../../src/features/payments/ports/order-release-port.ts";

const released: OrderReleasePort = { isReleasedForRefund: async () => true };
const gated = !isHappyPathAvailable();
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
    `INSERT INTO users (email, password_hash, role)
     VALUES ($1, 'x', $2) RETURNING id`,
    [`n-${randomUUID().slice(0, 8)}@example.com`, role],
  );
  return row.rows[0].id;
}

type Fixture = {
  orderId: string;
  orderCode: string;
  paymentId: string;
  itemId: string;
  conversationId: string;
  userEmail: string;
};

async function seedFixture(
  c: PoolClient,
  userId: string,
  total = "10.00",
): Promise<Fixture> {
  await c.query(`UPDATE payment_methods SET is_enabled = true WHERE code = 'qr_bob'`);
  const hash = createHash("sha256").update(randomUUID()).digest();
  const order = await c.query<{ id: string; public_code: string }>(
    `INSERT INTO orders (
       user_id, buyer_type, access_token_hash, status, currency, subtotal,
       discount_total, total, expires_at, price_audience, fx_rate_to_bob
     ) VALUES ($1, 'customer', $2, 'paid', 'BOB', $3::numeric, 0, $3::numeric,
               now() + interval '20 minutes', 'client', 6.960000)
     RETURNING id, public_code`,
    [userId, hash, total],
  );
  const orderId = order.rows[0].id;

  const productId = randomUUID();
  await c.query(
    `INSERT INTO products (id, title, slug, status) VALUES ($1, $2, $3, 'active')`,
    [productId, `P ${productId}`, `p-${productId}`],
  );
  const variantId = randomUUID();
  await c.query(
    `INSERT INTO product_variants
       (id, product_id, name, fulfillment_type, price_mode, list_price, is_enabled)
     VALUES ($1, $2, 'v', 'own_stock', 'fixed', $3::numeric, true)`,
    [variantId, productId, total],
  );
  const item = await c.query<{ id: string }>(
    `INSERT INTO order_items (
       order_id, variant_id, product_title, variant_name, fulfillment_type,
       quantity, list_price, unit_price, line_total
     ) VALUES ($1, $2, 'P', 'v', 'own_stock', 1, $3::numeric, $3::numeric, $3::numeric)
     RETURNING id`,
    [orderId, variantId, total],
  );
  const payment = await c.query<{ id: string }>(
    `INSERT INTO payments (
       order_id, method_code, status, currency, amount_expected, amount_received,
       amount_bob, confirmed_at
     ) VALUES ($1, 'qr_bob', 'confirmed', 'BOB', $2::numeric, $2::numeric, $2::numeric, now())
     RETURNING id`,
    [orderId, total],
  );
  const conversation = await c.query<{ id: string }>(
    `INSERT INTO conversations (user_id, order_id, topic, status)
     VALUES ($1, $2, 'order_issue', 'open') RETURNING id`,
    [userId, orderId],
  );
  return {
    orderId,
    orderCode: order.rows[0].public_code,
    paymentId: payment.rows[0].id,
    itemId: item.rows[0].id,
    conversationId: conversation.rows[0].id,
    userEmail: (
      await c.query<{ email: string }>(`SELECT email FROM users WHERE id = $1`, [
        userId,
      ])
    ).rows[0].email,
  };
}

function requestInput(fixture: Fixture, userId: string) {
  return {
    conversationId: fixture.conversationId,
    orderId: fixture.orderId,
    orderItemId: fixture.itemId,
    reason: "motivo interno que no debe viajar",
    requestedByUserId: userId,
  };
}

async function jobsFor(c: PoolClient, refundId: string) {
  const out = await c.query<{
    dedup_key: string;
    payload: Record<string, unknown>;
  }>(
    `SELECT dedup_key, payload FROM jobs WHERE payload->>'refundId' = $1 ORDER BY dedup_key`,
    [refundId],
  );
  return out.rows;
}

test(
  "AC-R-10b: requested inserta 1 job refund:<id>:requested en la misma TX",
  { skip: gated },
  async () => {
    const pool = await testPool();
    await withTestTransaction(pool, async (c) => {
      const userId = await seedUser(c);
      const fixture = await seedFixture(c, userId);
      const result = await requestRefund(c, requestInput(fixture, userId), released);
      assert.equal(result.kind, "requested");
      if (result.kind !== "requested") return;

      const jobs = await jobsFor(c, result.refundId);
      assert.equal(jobs.length, 1);
      assert.equal(jobs[0].dedup_key, `refund:${result.refundId}:requested`);
      assert.deepEqual(Object.keys(jobs[0].payload).sort(), [
        "orderCode",
        "refundId",
        "status",
        "template",
        "to",
      ]);
      assert.equal(jobs[0].payload.to, fixture.userEmail);
      // Sin el código de pedido el correo no dice de qué compra habla.
      assert.equal(jobs[0].payload.orderCode, fixture.orderCode);
    });
  },
);

test(
  "AC-R-10b/10c: approved, done y rejected emiten 1 job cada uno, sin motivo en el payload",
  { skip: gated },
  async () => {
    const pool = await testPool();
    await withTestTransaction(pool, async (c) => {
      const userId = await seedUser(c);
      const admin = await seedUser(c, "admin");
      const fixture = await seedFixture(c, userId);

      const created = await requestRefund(c, requestInput(fixture, userId), released);
      assert.equal(created.kind, "requested");
      if (created.kind !== "requested") return;
      const refundId = created.refundId;

      await approveRefundRequest(c, {
        refundId,
        actorUserId: admin,
        destination: "original_method",
        ip: null,
      });
      await adminMarkRefundDone(c, {
        refundId,
        adminUserId: admin,
        externalRef: "ext-1",
        ip: null,
      });

      const jobs = await jobsFor(c, refundId);
      assert.deepEqual(
        jobs.map((job) => job.dedup_key).sort(),
        [
          `refund:${refundId}:approved`,
          `refund:${refundId}:done`,
          `refund:${refundId}:requested`,
        ].sort(),
      );
      for (const job of jobs) {
        assert.equal(job.payload.orderCode, fixture.orderCode, job.dedup_key ?? "");
        const serialized = JSON.stringify(job.payload);
        assert.ok(!serialized.includes("motivo interno"));
        assert.ok(!("reason" in job.payload));
        assert.ok(!("guest_whatsapp" in job.payload));
      }

      const other = await seedFixture(c, userId);
      const second = await requestRefund(c, requestInput(other, userId), released);
      assert.equal(second.kind, "requested");
      if (second.kind !== "requested") return;
      await rejectRefundRequest(c, {
        refundId: second.refundId,
        actorUserId: admin,
        reason: "motivo interno que no debe viajar",
        ip: null,
      });
      const rejectedJobs = await jobsFor(c, second.refundId);
      assert.deepEqual(
        rejectedJobs.map((job) => job.dedup_key).sort(),
        [
          `refund:${second.refundId}:rejected`,
          `refund:${second.refundId}:requested`,
        ].sort(),
      );
      const rejectedOnly = rejectedJobs.filter((job) =>
        job.dedup_key.endsWith(":rejected"),
      );
      assert.equal(rejectedOnly.length, 1);
      assert.ok(!JSON.stringify(rejectedOnly[0].payload).includes("motivo"));
    });
  },
);

test(
  "AC-R-10b: repetir el encolado no duplica (uq_jobs_dedup)",
  { skip: gated },
  async () => {
    const pool = await testPool();
    await withTestTransaction(pool, async (c) => {
      const refundId = randomUUID();
      const to = "dedup@example.com";
      await enqueueRefundStateJob(c, { refundId, status: "done", to });
      await enqueueRefundStateJob(c, { refundId, status: "done", to });
      const rows = await c.query<{ n: number }>(
        `SELECT count(*)::int AS n FROM jobs WHERE dedup_key = $1`,
        [refundStateDedupKey(refundId, "done")],
      );
      assert.equal(rows.rows[0].n, 1);
    });
  },
);

test(
  "AC-R-10c: si falla el INSERT del job, la transición se revierte",
  { skip: gated },
  async () => {
    const pool = await testPool();
    await withTestTransaction(pool, async (c) => {
      const userId = await seedUser(c);
      const fixture = await seedFixture(c, userId, "11.00");
      const failing = {
        query: (text: string, params?: unknown[]) => {
          if (text.includes("INSERT INTO jobs")) {
            return Promise.reject(new Error("job insert failed"));
          }
          return c.query(text, params);
        },
      } as unknown as PoolClient;

      // La TX es del llamador: un savepoint simula su rollback ante el fallo del outbox.
      await c.query("SAVEPOINT notif_fail");
      await assert.rejects(
        () => requestRefund(failing, requestInput(fixture, userId), released),
        /job insert failed/,
      );
      await c.query("ROLLBACK TO SAVEPOINT notif_fail");

      const rows = await c.query<{ n: number }>(
        `SELECT count(*)::int AS n FROM refunds WHERE conversation_id = $1`,
        [fixture.conversationId],
      );
      assert.equal(rows.rows[0].n, 0);
    });
  },
);

/**
 * S2 — reembolso directo a billetera desde el detalle del pedido (ítem o pedido total).
 * Nivel 3: PG real; tests unitarios en TX con ROLLBACK y concurrencia con limpieza.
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
import { refundOrderToWallet } from "../../src/features/admin/application/refund-order-to-wallet.ts";
import type { AdminDeps } from "../../src/features/admin/data/admin-mutation.ts";
import {
  ERROR_HTTP_STATUS,
  FORBIDDEN,
  REFUND_ACTION_NOT_ALLOWED,
  REFUND_ALREADY_DONE,
  REFUND_ITEM_ALREADY_ACTIVE,
  REFUND_ITEM_NOT_IN_ORDER,
  UNAUTHENTICATED,
  VALIDATION_FAILED,
} from "../../src/lib/errors/codes.ts";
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

after(async () => {
  if (sharedPool) await sharedPool.end();
});

function savepointPool(c: PoolClient): AdminDeps["pool"] {
  const wrapper = {
    query: (text: string, params?: unknown[]) => {
      if (text === "BEGIN") return c.query("SAVEPOINT rf");
      if (text === "COMMIT") return c.query("RELEASE SAVEPOINT rf");
      if (text === "ROLLBACK") return c.query("ROLLBACK TO SAVEPOINT rf");
      return c.query(text, params);
    },
    release: () => {},
  };
  return {
    connect: async () => wrapper,
    query: (text: string, params?: unknown[]) => c.query(text, params),
  } as unknown as AdminDeps["pool"];
}

function depsFor(client: PoolClient, session: SessionDTO | null): AdminDeps {
  return {
    getSession: async () => session,
    getIp: async () => "203.0.113.5",
    pool: savepointPool(client),
    invalidate: () => {},
    securitySink: () => {},
  };
}

function realDeps(pool: Pool, session: SessionDTO | null): AdminDeps {
  return {
    getSession: async () => session,
    getIp: async () => "203.0.113.5",
    pool,
    invalidate: () => {},
    securitySink: () => {},
  };
}

async function seedAdmin(c: PoolClient): Promise<SessionDTO> {
  const userId = randomUUID();
  await c.query(`INSERT INTO users (id, email, password_hash, role) VALUES ($1, $2, 'x', 'admin')`, [
    userId,
    `admin-${userId}@test.local`,
  ]);
  return { userId, role: "admin" };
}

async function seedUser(c: Pool | PoolClient): Promise<string> {
  const userId = randomUUID();
  await c.query(`INSERT INTO users (id, email, password_hash, role) VALUES ($1, $2, 'x', 'customer')`, [
    userId,
    `u-${userId}@test.local`,
  ]);
  return userId;
}

function parseCents(value: string): number {
  return Math.round(Number(value) * 100);
}

function formatCents(value: number): string {
  return (value / 100).toFixed(2);
}

type SeedItemInput = {
  fulfillmentType: "provider_code" | "provider_topup" | "own_stock" | "manual_chat";
  fulfillmentStatus?: "pending" | "awaiting_manual" | "delivered" | "failed" | "cancelled";
  lineTotal: string;
  productTitle?: string;
};

type Fixture = {
  orderId: string;
  paymentId: string;
  itemIds: string[];
  productIds: string[];
  variantIds: string[];
  providerVariantIds: string[];
};

async function seedOrder(
  db: Pool | PoolClient,
  opts: {
    userId: string | null;
    items: SeedItemInput[];
    status?: string;
    paymentStatus?: "confirmed" | "pending";
  },
): Promise<Fixture> {
  const total = formatCents(
    opts.items.reduce((sum, item) => sum + parseCents(item.lineTotal), 0),
  );
  const status = opts.status ?? "paid";
  const order = await db.query<{ id: string }>(
    `INSERT INTO orders (
       user_id, guest_email, buyer_type, access_token_hash, status, needs_attention,
       currency, subtotal, discount_total, total, price_audience, fx_rate_to_bob,
       paid_at
     ) VALUES ($1, $2, $3, $4, $5, false, 'BOB', $6::numeric, 0, $6::numeric, 'client', '6.960000',
       CASE WHEN $5::text IN ('paid', 'fulfilling', 'completed') THEN now() ELSE NULL END)
     RETURNING id`,
    [
      opts.userId,
      opts.userId ? null : `g-${randomUUID().slice(0, 8)}@test.local`,
      opts.userId ? "customer" : "guest",
      createHash("sha256").update(randomUUID()).digest(),
      status,
      total,
    ],
  );

  const itemIds: string[] = [];
  const productIds: string[] = [];
  const variantIds: string[] = [];
  const providerVariantIds: string[] = [];
  for (const item of opts.items) {
    const providerVariantId =
      item.fulfillmentType === "provider_code" || item.fulfillmentType === "provider_topup"
        ? (
            await db.query<{ id: string }>(
              `INSERT INTO provider_variants (provider, external_price_id, cost)
               VALUES ('centralone', $1, '1.0000')
               RETURNING id`,
              [`ext-${randomUUID()}`],
            )
          ).rows[0].id
        : null;
    if (providerVariantId) providerVariantIds.push(providerVariantId);
    const slug = `p-${randomUUID().slice(0, 8)}`;
    const productTitle = `${item.productTitle ?? `Producto ${item.fulfillmentType}`} ${slug}`;
    const product = await db.query<{ id: string }>(
      `INSERT INTO products (title, slug, status)
       VALUES ($1, $2, 'active')
       RETURNING id`,
      [productTitle, slug],
    );
    productIds.push(product.rows[0].id);
    const variant = await db.query<{ id: string }>(
      `INSERT INTO product_variants (
         product_id, name, fulfillment_type, provider_variant_id, price_mode, list_price, is_enabled
       ) VALUES ($1, 'v', $2, $3, 'fixed', $4::numeric, true)
       RETURNING id`,
      [product.rows[0].id, item.fulfillmentType, providerVariantId, item.lineTotal],
    );
    variantIds.push(variant.rows[0].id);
    const inserted = await db.query<{ id: string }>(
      `INSERT INTO order_items (
         order_id, variant_id, product_title, variant_name, fulfillment_type,
         quantity, list_price, unit_price, line_total, fulfillment_status
       ) VALUES ($1, $2, $3, 'v', $4, 1, $5::numeric, $5::numeric, $5::numeric, $6)
       RETURNING id`,
      [
        order.rows[0].id,
        variant.rows[0].id,
        productTitle,
        item.fulfillmentType,
        item.lineTotal,
        item.fulfillmentStatus ?? "delivered",
      ],
    );
    itemIds.push(inserted.rows[0].id);
  }

  const payment = await db.query<{ id: string }>(
    `INSERT INTO payments (
       order_id, method_code, status, currency, amount_expected, amount_received,
       amount_bob, confirmed_at
     ) VALUES ($1, 'qr_bob', $2, 'BOB', $3::numeric, $3::numeric, $3::numeric,
       CASE WHEN $2::text = 'confirmed' THEN now() ELSE NULL END)
     RETURNING id`,
    [order.rows[0].id, opts.paymentStatus ?? "confirmed", total],
  );

  return {
    orderId: order.rows[0].id,
    paymentId: payment.rows[0].id,
    itemIds,
    productIds,
    variantIds,
    providerVariantIds,
  };
}

async function seedRefund(
  c: PoolClient,
  fixture: Fixture,
  itemId: string,
  opts: { status: "requested" | "approved" | "done" | "rejected"; amountBob: string; actedBy: string },
): Promise<string> {
  const approver = opts.actedBy;
  const inserted = await c.query<{ id: string }>(
    `INSERT INTO refunds (
       order_id, payment_id, order_item_id, amount_bob, destination, status,
       approved_by, approved_at, processed_by, processed_at
     ) VALUES ($1, $2, $3, $4::numeric, 'wallet', $5,
       CASE WHEN $5::text IN ('approved', 'done') THEN $6::uuid ELSE NULL END,
       CASE WHEN $5::text IN ('approved', 'done') THEN now() ELSE NULL END,
       CASE WHEN $5::text = 'done' THEN $6::uuid ELSE NULL END,
       CASE WHEN $5::text = 'done' THEN now() ELSE NULL END)
     RETURNING id`,
    [fixture.orderId, fixture.paymentId, itemId, opts.amountBob, opts.status, approver],
  );
  return inserted.rows[0].id;
}

test("S2 authz: sin sesión 401, no-admin 403, input extra 422 e ítem ajeno/inexistente 404", { skip: !available }, async () => {
  const pool = await testPool();
  await withTestTransaction(pool, async (c) => {
    const admin = await seedAdmin(c);
    const userId = await seedUser(c);
    const fixture = await seedOrder(c, {
      userId,
      items: [
        { fulfillmentType: "manual_chat", lineTotal: "30.00" },
        { fulfillmentType: "manual_chat", lineTotal: "20.00" },
      ],
    });
    const itemId = fixture.itemIds[0] as string;

    const anonymous = await refundOrderToWallet(depsFor(c, null), { orderId: fixture.orderId });
    assert.equal(anonymous.ok, false);
    if (!anonymous.ok) {
      assert.equal(anonymous.error.code, UNAUTHENTICATED);
      assert.equal(ERROR_HTTP_STATUS[UNAUTHENTICATED], 401);
    }

    const customer: SessionDTO = { userId, role: "customer" };
    const forbidden = await refundOrderToWallet(depsFor(c, customer), { orderId: fixture.orderId });
    assert.equal(forbidden.ok, false);
    if (!forbidden.ok) {
      assert.equal(forbidden.error.code, FORBIDDEN);
      assert.equal(ERROR_HTTP_STATUS[FORBIDDEN], 403);
    }

    const extra = await refundOrderToWallet(depsFor(c, admin), {
      orderId: fixture.orderId,
      amountBob: "1.00",
    });
    assert.equal(extra.ok, false);
    if (!extra.ok) assert.equal(extra.error.code, VALIDATION_FAILED);

    const outside = await seedOrder(c, {
      userId,
      items: [{ fulfillmentType: "manual_chat", lineTotal: "10.00" }],
    });
    const foreignItem = await refundOrderToWallet(depsFor(c, admin), {
      orderId: fixture.orderId,
      orderItemId: outside.itemIds[0],
    });
    assert.equal(foreignItem.ok, false);
    if (!foreignItem.ok) {
      assert.equal(foreignItem.error.code, REFUND_ITEM_NOT_IN_ORDER);
      assert.equal(ERROR_HTTP_STATUS[REFUND_ITEM_NOT_IN_ORDER], 404);
    }

    const missingItem = await refundOrderToWallet(depsFor(c, admin), {
      orderId: fixture.orderId,
      orderItemId: randomUUID(),
    });
    assert.equal(missingItem.ok, false);
    if (!missingItem.ok) assert.equal(missingItem.error.code, REFUND_ITEM_NOT_IN_ORDER);

    const refunds = await c.query(`SELECT 1 FROM refunds WHERE order_item_id = $1`, [itemId]);
    assert.equal(refunds.rowCount, 0);
    const ledger = await c.query(`SELECT 1 FROM wallet_ledger WHERE order_id = $1`, [fixture.orderId]);
    assert.equal(ledger.rowCount, 0);
  });
});

test("S2 rechazos: invitado, pedido no permitido, sin pago confirmado e ítem no elegible ⇒ 409 sin escrituras", { skip: !available }, async () => {
  const pool = await testPool();
  await withTestTransaction(pool, async (c) => {
    const admin = await seedAdmin(c);
    const userId = await seedUser(c);
    const guest = await seedOrder(c, {
      userId: null,
      items: [{ fulfillmentType: "manual_chat", lineTotal: "40.00" }],
    });
    const guestRes = await refundOrderToWallet(depsFor(c, admin), { orderId: guest.orderId });
    assert.equal(guestRes.ok, false);
    if (!guestRes.ok) {
      assert.equal(guestRes.error.code, REFUND_ACTION_NOT_ALLOWED);
      assert.equal(ERROR_HTTP_STATUS[REFUND_ACTION_NOT_ALLOWED], 409);
    }

    const pendingOrder = await seedOrder(c, {
      userId,
      status: "pending_payment",
      paymentStatus: "pending",
      items: [{ fulfillmentType: "manual_chat", lineTotal: "40.00" }],
    });
    const pendingRes = await refundOrderToWallet(depsFor(c, admin), {
      orderId: pendingOrder.orderId,
    });
    assert.equal(pendingRes.ok, false);
    if (!pendingRes.ok) assert.equal(pendingRes.error.code, REFUND_ACTION_NOT_ALLOWED);

    const unpaid = await seedOrder(c, {
      userId,
      status: "paid",
      paymentStatus: "pending",
      items: [{ fulfillmentType: "manual_chat", lineTotal: "40.00" }],
    });
    const unpaidRes = await refundOrderToWallet(depsFor(c, admin), { orderId: unpaid.orderId });
    assert.equal(unpaidRes.ok, false);
    if (!unpaidRes.ok) assert.equal(unpaidRes.error.code, REFUND_ACTION_NOT_ALLOWED);

    const ineligible = await seedOrder(c, {
      userId,
      items: [
        { fulfillmentType: "manual_chat", fulfillmentStatus: "awaiting_manual", lineTotal: "20.00" },
        { fulfillmentType: "provider_code", fulfillmentStatus: "pending", lineTotal: "20.00" },
      ],
    });
    const ineligibleItem = await refundOrderToWallet(depsFor(c, admin), {
      orderId: ineligible.orderId,
      orderItemId: ineligible.itemIds[0],
    });
    assert.equal(ineligibleItem.ok, false);
    if (!ineligibleItem.ok) assert.equal(ineligibleItem.error.code, REFUND_ACTION_NOT_ALLOWED);

    const ineligibleOrder = await refundOrderToWallet(depsFor(c, admin), {
      orderId: ineligible.orderId,
    });
    assert.equal(ineligibleOrder.ok, false);
    if (!ineligibleOrder.ok) assert.equal(ineligibleOrder.error.code, REFUND_ACTION_NOT_ALLOWED);

    for (const orderId of [guest.orderId, pendingOrder.orderId, unpaid.orderId, ineligible.orderId]) {
      const refunds = await c.query(`SELECT 1 FROM refunds WHERE order_id = $1`, [orderId]);
      assert.equal(refunds.rowCount, 0);
      const ledger = await c.query(`SELECT 1 FROM wallet_ledger WHERE order_id = $1`, [orderId]);
      assert.equal(ledger.rowCount, 0);
    }
  });
});

test("S2 ítem único: delivered registrado ⇒ refund done, ledger prorrateado, job, audit y sin tocar estados", { skip: !available }, async () => {
  const pool = await testPool();
  await withTestTransaction(pool, async (c) => {
    const admin = await seedAdmin(c);
    const userId = await seedUser(c);
    const fixture = await seedOrder(c, {
      userId,
      status: "completed",
      items: [
        { fulfillmentType: "manual_chat", fulfillmentStatus: "delivered", lineTotal: "69.60", productTitle: "Cuenta" },
        { fulfillmentType: "manual_chat", fulfillmentStatus: "delivered", lineTotal: "139.20" },
      ],
    });
    const itemId = fixture.itemIds[0] as string;

    const result = await refundOrderToWallet(depsFor(c, admin), {
      orderId: fixture.orderId,
      orderItemId: itemId,
    });
    assert.equal(result.ok, true, JSON.stringify(result));
    if (!result.ok) return;
    assert.equal(result.data.orderId, fixture.orderId);
    assert.equal(result.data.refunds.length, 1);
    const refund = result.data.refunds[0]!;
    assert.equal(refund.orderItemId, itemId);
    assert.equal(refund.amountBob, "69.60");
    assert.equal(refund.amountUsd, "10.00");
    assert.match(refund.productTitle, /^Cuenta /);
    assert.equal(result.data.totalAmountBob, "69.60");
    assert.equal(result.data.totalAmountUsd, "10.00");

    const row = await c.query<{
      status: string;
      destination: string;
      amount_bob: string;
      approved_by: string;
      processed_by: string;
    }>(
      `SELECT status, destination, amount_bob::text AS amount_bob,
              approved_by::text AS approved_by, processed_by::text AS processed_by
       FROM refunds WHERE id = $1`,
      [refund.refundId],
    );
    assert.equal(row.rowCount, 1);
    assert.equal(row.rows[0]?.status, "done");
    assert.equal(row.rows[0]?.destination, "wallet");
    assert.equal(row.rows[0]?.amount_bob, "69.60");
    assert.equal(row.rows[0]?.approved_by, admin.userId);
    assert.equal(row.rows[0]?.processed_by, admin.userId);

    const ledger = await c.query<{ amount: string; idempotency_key: string; entry_type: string }>(
      `SELECT amount_usd::text AS amount, idempotency_key, entry_type
       FROM wallet_ledger WHERE refund_id = $1`,
      [refund.refundId],
    );
    assert.equal(ledger.rowCount, 1);
    assert.equal(ledger.rows[0]?.amount, "10.00");
    assert.equal(ledger.rows[0]?.idempotency_key, `refund:${refund.refundId}`);
    assert.equal(ledger.rows[0]?.entry_type, "refund_credit");

    const wallet = await c.query<{ balance: string }>(
      `SELECT balance_usd::text AS balance FROM wallets WHERE user_id = $1`,
      [userId],
    );
    assert.equal(wallet.rows[0]?.balance, "10.00");

    const job = await c.query(`SELECT 1 FROM jobs WHERE dedup_key = $1`, [
      `refund:${refund.refundId}:done`,
    ]);
    assert.equal(job.rowCount, 1);

    const audit = await c.query<{
      actor_user_id: string;
      entity_type: string;
      before: { status?: string };
      after: { status?: string; totalAmountBob?: string };
    }>(
      `SELECT actor_user_id::text AS actor_user_id, entity_type, before, after
       FROM audit_log WHERE action = 'order.refund_to_wallet' AND entity_id = $1`,
      [fixture.orderId],
    );
    assert.equal(audit.rowCount, 1);
    assert.equal(audit.rows[0]?.actor_user_id, admin.userId);
    assert.equal(audit.rows[0]?.entity_type, "order");
    assert.equal(audit.rows[0]?.before.status, "completed");
    assert.equal(audit.rows[0]?.after.status, "completed");
    assert.equal(audit.rows[0]?.after.totalAmountBob, "69.60");

    const order = await c.query<{ status: string }>(`SELECT status FROM orders WHERE id = $1`, [
      fixture.orderId,
    ]);
    assert.equal(order.rows[0]?.status, "completed");
    const items = await c.query<{ id: string; fulfillment_status: string }>(
      `SELECT id::text AS id, fulfillment_status FROM order_items WHERE order_id = $1`,
      [fixture.orderId],
    );
    const statuses = new Map(items.rows.map((r) => [r.id, r.fulfillment_status]));
    assert.equal(statuses.get(fixture.itemIds[0] as string), "delivered");
    assert.equal(statuses.get(fixture.itemIds[1] as string), "delivered");

    const second = await refundOrderToWallet(depsFor(c, admin), {
      orderId: fixture.orderId,
      orderItemId: itemId,
    });
    assert.equal(second.ok, false);
    if (!second.ok) {
      assert.equal(second.error.code, REFUND_ALREADY_DONE);
      assert.equal(ERROR_HTTP_STATUS[REFUND_ALREADY_DONE], 409);
    }
    const ledgerAfter = await c.query<{ count: number }>(
      `SELECT count(*)::int AS count FROM wallet_ledger WHERE refund_id = $1`,
      [refund.refundId],
    );
    assert.equal(ledgerAfter.rows[0]?.count, 1);
  });
});

test("S2 fallo de proveedor permitido y reembolso activo rechazado sin duplicar", { skip: !available }, async () => {
  const pool = await testPool();
  await withTestTransaction(pool, async (c) => {
    const admin = await seedAdmin(c);
    const userId = await seedUser(c);
    const fixture = await seedOrder(c, {
      userId,
      items: [
        { fulfillmentType: "provider_code", fulfillmentStatus: "failed", lineTotal: "25.00" },
        { fulfillmentType: "provider_topup", fulfillmentStatus: "failed", lineTotal: "25.00" },
      ],
    });
    const [failedId, activeId] = fixture.itemIds as [string, string];
    const activeRefundId = await seedRefund(c, fixture, activeId, {
      status: "requested",
      amountBob: "25.00",
      actedBy: admin.userId,
    });

    const failedRes = await refundOrderToWallet(depsFor(c, admin), {
      orderId: fixture.orderId,
      orderItemId: failedId,
    });
    assert.equal(failedRes.ok, true, JSON.stringify(failedRes));
    if (!failedRes.ok) return;
    assert.equal(failedRes.data.totalAmountBob, "25.00");
    assert.equal(failedRes.data.totalAmountUsd, "3.59");

    const activeRes = await refundOrderToWallet(depsFor(c, admin), {
      orderId: fixture.orderId,
      orderItemId: activeId,
    });
    assert.equal(activeRes.ok, false);
    if (!activeRes.ok) {
      assert.equal(activeRes.error.code, REFUND_ITEM_ALREADY_ACTIVE);
      assert.equal(ERROR_HTTP_STATUS[REFUND_ITEM_ALREADY_ACTIVE], 409);
    }

    const wholeRes = await refundOrderToWallet(depsFor(c, admin), {
      orderId: fixture.orderId,
    });
    assert.equal(wholeRes.ok, false);
    if (!wholeRes.ok) assert.equal(wholeRes.error.code, REFUND_ITEM_ALREADY_ACTIVE);

    const active = await c.query<{ status: string }>(`SELECT status FROM refunds WHERE id = $1`, [
      activeRefundId,
    ]);
    assert.equal(active.rows[0]?.status, "requested");
    const ledger = await c.query<{ count: number }>(
      `SELECT count(*)::int AS count FROM wallet_ledger WHERE order_id = $1`,
      [fixture.orderId],
    );
    assert.equal(ledger.rows[0]?.count, 1);
  });
});

test("S2 pedido total: una fila done por ítem, suma el pagado, saltea done y rechaza si no queda nada", { skip: !available }, async () => {
  const pool = await testPool();
  await withTestTransaction(pool, async (c) => {
    const admin = await seedAdmin(c);
    const userId = await seedUser(c);
    const fixture = await seedOrder(c, {
      userId,
      items: [
        { fulfillmentType: "manual_chat", fulfillmentStatus: "delivered", lineTotal: "10.00" },
        { fulfillmentType: "provider_topup", fulfillmentStatus: "failed", lineTotal: "20.00" },
        { fulfillmentType: "manual_chat", fulfillmentStatus: "delivered", lineTotal: "30.00" },
      ],
    });
    const alreadyDoneId = await seedRefund(c, fixture, fixture.itemIds[0] as string, {
      status: "done",
      amountBob: "10.00",
      actedBy: admin.userId,
    });

    const result = await refundOrderToWallet(depsFor(c, admin), { orderId: fixture.orderId });
    assert.equal(result.ok, true, JSON.stringify(result));
    if (!result.ok) return;
    assert.equal(result.data.refunds.length, 2);
    assert.deepEqual(
      result.data.refunds.map((r) => r.orderItemId),
      [fixture.itemIds[1], fixture.itemIds[2]],
    );
    assert.equal(result.data.totalAmountBob, "50.00");
    assert.equal(result.data.refunds[0]?.amountBob, "20.00");
    assert.equal(result.data.refunds[1]?.amountBob, "30.00");
    assert.equal(result.data.refunds[0]?.amountUsd, "2.87");
    assert.equal(result.data.refunds[1]?.amountUsd, "4.31");
    assert.equal(result.data.totalAmountUsd, "7.18");

    const rows = await c.query<{ order_item_id: string; status: string; destination: string }>(
      `SELECT order_item_id::text AS order_item_id, status, destination
       FROM refunds WHERE order_id = $1 ORDER BY order_item_id`,
      [fixture.orderId],
    );
    assert.equal(rows.rowCount, 3);
    for (const row of rows.rows) {
      assert.equal(row.status, "done");
      assert.equal(row.destination, "wallet");
    }

    const ledger = await c.query<{ count: number; total: string }>(
      `SELECT count(*)::int AS count, SUM(amount_usd)::text AS total
       FROM wallet_ledger WHERE order_id = $1 AND entry_type = 'refund_credit'`,
      [fixture.orderId],
    );
    assert.equal(ledger.rows[0]?.count, 2);
    assert.equal(ledger.rows[0]?.total, "7.18");
    const doneRow = await c.query<{ count: number }>(
      `SELECT count(*)::int AS count FROM wallet_ledger WHERE refund_id = $1`,
      [alreadyDoneId],
    );
    assert.equal(doneRow.rows[0]?.count, 0);

    const wallet = await c.query<{ balance: string }>(
      `SELECT balance_usd::text AS balance FROM wallets WHERE user_id = $1`,
      [userId],
    );
    assert.equal(wallet.rows[0]?.balance, "7.18");

    const audit = await c.query<{ after: { totalAmountBob?: string; refunds?: unknown[] } }>(
      `SELECT after FROM audit_log WHERE action = 'order.refund_to_wallet' AND entity_id = $1`,
      [fixture.orderId],
    );
    assert.equal(audit.rowCount, 1);
    assert.equal(audit.rows[0]?.after.totalAmountBob, "50.00");
    assert.equal(audit.rows[0]?.after.refunds?.length, 2);

    const order = await c.query<{ status: string }>(`SELECT status FROM orders WHERE id = $1`, [
      fixture.orderId,
    ]);
    assert.equal(order.rows[0]?.status, "paid");
    const items = await c.query<{ id: string; fulfillment_status: string }>(
      `SELECT id::text AS id, fulfillment_status FROM order_items WHERE order_id = $1`,
      [fixture.orderId],
    );
    const statuses = new Map(items.rows.map((r) => [r.id, r.fulfillment_status]));
    assert.equal(statuses.get(fixture.itemIds[1] as string), "failed");
    assert.equal(statuses.get(fixture.itemIds[2] as string), "delivered");

    const again = await refundOrderToWallet(depsFor(c, admin), { orderId: fixture.orderId });
    assert.equal(again.ok, false);
    if (!again.ok) {
      assert.equal(again.error.code, REFUND_ALREADY_DONE);
      assert.equal(ERROR_HTTP_STATUS[REFUND_ALREADY_DONE], 409);
    }
    const ledgerAfter = await c.query<{ count: number }>(
      `SELECT count(*)::int AS count FROM wallet_ledger WHERE order_id = $1`,
      [fixture.orderId],
    );
    assert.equal(ledgerAfter.rows[0]?.count, 2);
  });
});

test("S2 concurrencia real: dos reembolsos simultáneos del pedido total acreditan una sola vez", { skip: !available }, async () => {
  const pool = await testPool();
  const adminId = "00000000-0000-4000-8000-0000000000b1";
  const admin: SessionDTO = { userId: adminId, role: "admin" };
  await pool.query(
    `INSERT INTO users (id, email, password_hash, role)
     VALUES ($1, 'admin-refund-order-concurrency@test.local', 'x', 'admin')
     ON CONFLICT (id) DO NOTHING`,
    [adminId],
  );
  const userId = await seedUser(pool);
  const fixture = await seedOrder(pool, {
    userId,
    items: [
      { fulfillmentType: "manual_chat", fulfillmentStatus: "delivered", lineTotal: "69.60" },
      { fulfillmentType: "manual_chat", fulfillmentStatus: "delivered", lineTotal: "69.60" },
    ],
  });
  const refundIds: string[] = [];

  const cleanup = async () => {
    if (refundIds.length > 0) {
      await pool.query(`DELETE FROM jobs WHERE dedup_key = ANY($1::text[])`, [
        refundIds.map((id) => `refund:${id}:done`),
      ]);
    }
    await pool.query(`ALTER TABLE wallet_ledger DISABLE TRIGGER trg_wallet_ledger_append_only`);
    try {
      await pool.query(`DELETE FROM wallet_ledger WHERE order_id = $1`, [fixture.orderId]);
    } finally {
      await pool.query(`ALTER TABLE wallet_ledger ENABLE TRIGGER trg_wallet_ledger_append_only`);
    }
    const existingRefunds = await pool.query<{ id: string }>(
      `SELECT id::text AS id FROM refunds WHERE order_id = $1`,
      [fixture.orderId],
    );
    for (const id of existingRefunds.rows.map((r) => r.id)) refundIds.push(id);
    await pool.query(`DELETE FROM refunds WHERE order_id = $1`, [fixture.orderId]);
    await pool.query(`DELETE FROM payments WHERE order_id = $1`, [fixture.orderId]);
    await pool.query(`DELETE FROM order_items WHERE order_id = $1`, [fixture.orderId]);
    await pool.query(`DELETE FROM orders WHERE id = $1`, [fixture.orderId]);
    await pool.query(`DELETE FROM wallets WHERE user_id = $1`, [userId]);
    await pool.query(`DELETE FROM users WHERE id = $1`, [userId]);
    await pool.query(`DELETE FROM product_variants WHERE id = ANY($1::uuid[])`, [fixture.variantIds]);
    await pool.query(`DELETE FROM products WHERE id = ANY($1::uuid[])`, [fixture.productIds]);
  };

  try {
    const run = () => refundOrderToWallet(realDeps(pool, admin), { orderId: fixture.orderId });
    const [a, b] = await Promise.all([run(), run()]);
    const successes = [a, b].filter((result) => result.ok);
    assert.equal(successes.length, 1, JSON.stringify({ a, b }));
    const failure = [a, b].find((result) => !result.ok);
    assert.ok(failure && !failure.ok);
    if (failure && !failure.ok) assert.equal(failure.error.code, REFUND_ALREADY_DONE);

    const refunds = await pool.query<{ id: string; status: string; destination: string }>(
      `SELECT id::text AS id, status, destination FROM refunds WHERE order_id = $1`,
      [fixture.orderId],
    );
    assert.equal(refunds.rowCount, 2);
    refundIds.push(...refunds.rows.map((r) => r.id));
    for (const row of refunds.rows) {
      assert.equal(row.status, "done");
      assert.equal(row.destination, "wallet");
    }

    const ledger = await pool.query<{ count: number; total: string }>(
      `SELECT count(*)::int AS count, SUM(amount_usd)::text AS total
       FROM wallet_ledger WHERE order_id = $1 AND entry_type = 'refund_credit'`,
      [fixture.orderId],
    );
    assert.equal(ledger.rows[0]?.count, 2);
    assert.equal(ledger.rows[0]?.total, "20.00");

    const wallet = await pool.query<{ balance: string }>(
      `SELECT balance_usd::text AS balance FROM wallets WHERE user_id = $1`,
      [userId],
    );
    assert.equal(wallet.rows[0]?.balance, "20.00");

    const audit = await pool.query<{ count: number }>(
      `SELECT count(*)::int AS count FROM audit_log
       WHERE action = 'order.refund_to_wallet' AND entity_id = $1`,
      [fixture.orderId],
    );
    assert.equal(audit.rows[0]?.count, 1);
  } finally {
    await cleanup();
  }
});

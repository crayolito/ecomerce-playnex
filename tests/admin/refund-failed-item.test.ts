/**
 * S9 — reembolso a billetera de un ítem con falla de proveedor desde Admin.
 * Nivel 3: PG real; cada test unitario corre en TX con ROLLBACK y la prueba de
 * concurrencia usa conexiones reales con limpieza explícita del ledger.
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
import { refundFailedItemToWallet } from "../../src/features/admin/application/refund-failed-item.ts";
import type { AdminDeps } from "../../src/features/admin/data/admin-mutation.ts";
import {
  getProviderFailure,
  listProviderFailures,
} from "../../src/features/vemper/data/admin-failures.ts";
import {
  ERROR_HTTP_STATUS,
  FORBIDDEN,
  REFUND_ACTION_NOT_ALLOWED,
  REFUND_ALREADY_DONE,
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

/** `pool` con BEGIN/COMMIT/ROLLBACK → savepoints dentro de la TX del test. */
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
  failureReason?: string | null;
};

type Fixture = {
  orderId: string;
  orderCode: string;
  paymentId: string;
  itemIds: string[];
  productIds: string[];
  variantIds: string[];
  providerVariantIds: string[];
};

/** Pedido con N ítems y un pago confirmado por el total de líneas. */
async function seedOrder(
  db: Pool | PoolClient,
  opts: { userId: string | null; items: SeedItemInput[]; status?: string; needsAttention?: boolean },
): Promise<Fixture> {
  const totalCents = opts.items.reduce((sum, item) => sum + parseCents(item.lineTotal), 0);
  const total = formatCents(totalCents);
  const status = opts.status ?? "paid";
  const order = await db.query<{ id: string; public_code: string }>(
    `INSERT INTO orders (
       user_id, guest_email, buyer_type, access_token_hash, status, needs_attention,
       currency, subtotal, discount_total, total, price_audience, fx_rate_to_bob,
       paid_at
     ) VALUES ($1, $2, $3, $4, $5, $6, 'BOB', $7::numeric, 0, $7::numeric, 'client', '6.960000',
       CASE WHEN $5::text = 'paid' THEN now() ELSE NULL END)
     RETURNING id, public_code`,
    [
      opts.userId,
      opts.userId ? null : `g-${randomUUID().slice(0, 8)}@test.local`,
      opts.userId ? "customer" : "guest",
      createHash("sha256").update(randomUUID()).digest(),
      status,
      opts.needsAttention ?? false,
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
         quantity, list_price, unit_price, line_total, fulfillment_status, failure_reason
       ) VALUES ($1, $2, $3, 'v', $4, 1, $5::numeric, $5::numeric, $5::numeric, $6, $7)
       RETURNING id`,
      [
        order.rows[0].id,
        variant.rows[0].id,
        productTitle,
        item.fulfillmentType,
        item.lineTotal,
        item.fulfillmentStatus ?? "failed",
        item.failureReason ?? (item.fulfillmentStatus === "failed" ? "proveedor rechazó el pedido" : null),
      ],
    );
    itemIds.push(inserted.rows[0].id);
  }

  const payment = await db.query<{ id: string }>(
    `INSERT INTO payments (
       order_id, method_code, status, currency, amount_expected, amount_received,
       amount_bob, confirmed_at
     ) VALUES ($1, 'qr_bob', 'confirmed', 'BOB', $2::numeric, $2::numeric, $2::numeric, now())
     RETURNING id`,
    [order.rows[0].id, total],
  );

  return {
    orderId: order.rows[0].id,
    orderCode: order.rows[0].public_code,
    paymentId: payment.rows[0].id,
    itemIds,
    productIds,
    variantIds,
    providerVariantIds,
  };
}

async function seedManualConversation(
  db: Pool | PoolClient,
  input: { orderId: string; orderItemId: string; userId: string },
): Promise<string> {
  const result = await db.query<{ id: string }>(
    `INSERT INTO conversations (user_id, order_id, order_item_id, topic, status, note)
     VALUES ($1, $2, $3, 'manual_request', 'open', 'Entrega manual')
     RETURNING id`,
    [input.userId, input.orderId, input.orderItemId],
  );
  return result.rows[0].id;
}

async function seedActiveRefund(
  c: PoolClient,
  fixture: Fixture,
  itemId: string,
  opts: { status: "requested" | "approved"; amountBob: string; approvedBy?: string },
): Promise<string> {
  const refund = await c.query<{ id: string }>(
    `INSERT INTO refunds (
       order_id, payment_id, order_item_id, amount_bob, destination, status, approved_by, approved_at
     ) VALUES ($1, $2, $3, $4::numeric, 'wallet', $5, $6, $7::timestamptz)
     RETURNING id`,
    [
      fixture.orderId,
      fixture.paymentId,
      itemId,
      opts.amountBob,
      opts.status,
      opts.status === "approved" ? (opts.approvedBy ?? randomUUID()) : null,
      opts.status === "approved" ? new Date().toISOString() : null,
    ],
  );
  return refund.rows[0].id;
}

test("S9 authz: sin sesión 401, no-admin 403, input extra 422 e ítem inexistente 404 sin escrituras", { skip: !available }, async () => {
  const pool = await testPool();
  await withTestTransaction(pool, async (c) => {
    const admin = await seedAdmin(c);
    const userId = await seedUser(c);
    const fixture = await seedOrder(c, {
      userId,
      items: [{ fulfillmentType: "provider_code", lineTotal: "69.60" }],
    });
    const itemId = fixture.itemIds[0];

    const anonymous = await refundFailedItemToWallet(depsFor(c, null), { orderItemId: itemId });
    assert.equal(anonymous.ok, false);
    if (!anonymous.ok) {
      assert.equal(anonymous.error.code, UNAUTHENTICATED);
      assert.equal(ERROR_HTTP_STATUS[UNAUTHENTICATED], 401);
    }

    const customer: SessionDTO = { userId, role: "customer" };
    const forbidden = await refundFailedItemToWallet(depsFor(c, customer), { orderItemId: itemId });
    assert.equal(forbidden.ok, false);
    if (!forbidden.ok) {
      assert.equal(forbidden.error.code, FORBIDDEN);
      assert.equal(ERROR_HTTP_STATUS[FORBIDDEN], 403);
    }

    const extra = await refundFailedItemToWallet(depsFor(c, admin), {
      orderItemId: itemId,
      amountBob: "1.00",
    });
    assert.equal(extra.ok, false);
    if (!extra.ok) assert.equal(extra.error.code, VALIDATION_FAILED);

    const unknown = await refundFailedItemToWallet(depsFor(c, admin), {
      orderItemId: randomUUID(),
    });
    assert.equal(unknown.ok, false);
    if (!unknown.ok) {
      assert.equal(unknown.error.code, REFUND_ITEM_NOT_IN_ORDER);
      assert.equal(ERROR_HTTP_STATUS[REFUND_ITEM_NOT_IN_ORDER], 404);
    }

    const refunds = await c.query(`SELECT 1 FROM refunds WHERE order_item_id = $1`, [itemId]);
    assert.equal(refunds.rowCount, 0);
    const item = await c.query<{ fulfillment_status: string }>(
      `SELECT fulfillment_status FROM order_items WHERE id = $1`,
      [itemId],
    );
    assert.equal(item.rows[0].fulfillment_status, "failed");
  });
});

test("S9: ítem fallido de proveedor registrado ⇒ refund done, 1 crédito, ítem cancelled, pedido completed y audit", { skip: !available }, async () => {
  const pool = await testPool();
  await withTestTransaction(pool, async (c) => {
    const admin = await seedAdmin(c);
    const userId = await seedUser(c);
    const fixture = await seedOrder(c, {
      userId,
      items: [{ fulfillmentType: "provider_code", lineTotal: "69.60" }],
    });
    const itemId = fixture.itemIds[0] as string;

    const first = await refundFailedItemToWallet(depsFor(c, admin), { orderItemId: itemId });
    assert.equal(first.ok, true, JSON.stringify(first));
    if (!first.ok) return;
    assert.equal(first.data.orderItemId, itemId);
    assert.equal(first.data.amountBob, "69.60");
    assert.equal(first.data.orderStatus, "completed");
    const refundId = first.data.refundId;

    const refund = await c.query<{
      status: string;
      destination: string;
      amount_bob: string;
      payment_id: string;
      approved_by: string;
      processed_by: string;
      approved_at: string | null;
      processed_at: string | null;
    }>(
      `SELECT status, destination, amount_bob::text AS amount_bob, payment_id::text AS payment_id,
              approved_by::text AS approved_by, processed_by::text AS processed_by,
              approved_at::text AS approved_at, processed_at::text AS processed_at
       FROM refunds WHERE id = $1`,
      [refundId],
    );
    assert.equal(refund.rowCount, 1);
    const row = refund.rows[0];
    assert.equal(row.status, "done");
    assert.equal(row.destination, "wallet");
    assert.equal(row.amount_bob, "69.60");
    assert.equal(row.payment_id, fixture.paymentId);
    assert.equal(row.approved_by, admin.userId);
    assert.equal(row.processed_by, admin.userId);
    assert.ok(row.approved_at);
    assert.ok(row.processed_at);

    const ledger = await c.query<{ amount: string; idempotency_key: string; entry_type: string }>(
      `SELECT amount_usd::text AS amount, idempotency_key, entry_type
       FROM wallet_ledger WHERE refund_id = $1`,
      [refundId],
    );
    assert.equal(ledger.rowCount, 1);
    assert.equal(ledger.rows[0].amount, "10.00");
    assert.equal(ledger.rows[0].idempotency_key, `refund:${refundId}`);
    assert.equal(ledger.rows[0].entry_type, "refund_credit");

    const wallet = await c.query<{ balance: string }>(
      `SELECT balance_usd::text AS balance FROM wallets WHERE user_id = $1`,
      [userId],
    );
    assert.equal(wallet.rows[0]?.balance, "10.00");

    const job = await c.query(`SELECT 1 FROM jobs WHERE dedup_key = $1`, [`refund:${refundId}:done`]);
    assert.equal(job.rowCount, 1);

    const item = await c.query<{ fulfillment_status: string }>(
      `SELECT fulfillment_status FROM order_items WHERE id = $1`,
      [itemId],
    );
    assert.equal(item.rows[0].fulfillment_status, "cancelled");

    const order = await c.query<{ status: string; completed_at: string | null; needs_attention: boolean }>(
      `SELECT status, completed_at::text AS completed_at, needs_attention FROM orders WHERE id = $1`,
      [fixture.orderId],
    );
    assert.equal(order.rows[0].status, "completed");
    assert.ok(order.rows[0].completed_at);
    assert.equal(order.rows[0].needs_attention, false);

    const audit = await c.query<{
      action: string;
      entity_type: string;
      actor_user_id: string;
      after: { amountBob?: string; destination?: string; orderStatus?: string };
    }>(
      `SELECT action, entity_type, actor_user_id, after
       FROM audit_log WHERE entity_type = 'order_item' AND entity_id = $1`,
      [itemId],
    );
    assert.equal(audit.rowCount, 1);
    assert.equal(audit.rows[0].action, "entrega.refund_failed_item");
    assert.equal(audit.rows[0].actor_user_id, admin.userId);
    assert.equal(audit.rows[0].after.amountBob, "69.60");
    assert.equal(audit.rows[0].after.destination, "wallet");
    assert.equal(audit.rows[0].after.orderStatus, "completed");

    const conversations = await c.query(`SELECT 1 FROM conversations WHERE order_id = $1`, [fixture.orderId]);
    assert.equal(conversations.rowCount, 0);

    const second = await refundFailedItemToWallet(depsFor(c, admin), { orderItemId: itemId });
    assert.equal(second.ok, false);
    if (!second.ok) {
      assert.equal(second.error.code, REFUND_ALREADY_DONE);
      assert.equal(ERROR_HTTP_STATUS[REFUND_ALREADY_DONE], 409);
    }
    const ledgerAfter = await c.query(`SELECT 1 FROM wallet_ledger WHERE refund_id = $1`, [refundId]);
    assert.equal(ledgerAfter.rowCount, 1);
    const refundsAfter = await c.query(`SELECT 1 FROM refunds WHERE order_item_id = $1`, [itemId]);
    assert.equal(refundsAfter.rowCount, 1);
    const auditAfter = await c.query(
      `SELECT 1 FROM audit_log WHERE action = 'entrega.refund_failed_item' AND entity_id = $1`,
      [itemId],
    );
    assert.equal(auditAfter.rowCount, 1);
  });
});

test("S9: reutiliza refund requested del ítem sin duplicar fila ni crédito", { skip: !available }, async () => {
  const pool = await testPool();
  await withTestTransaction(pool, async (c) => {
    const admin = await seedAdmin(c);
    const userId = await seedUser(c);
    const fixture = await seedOrder(c, {
      userId,
      items: [{ fulfillmentType: "provider_topup", lineTotal: "50.00" }],
    });
    const itemId = fixture.itemIds[0] as string;
    const refundId = await seedActiveRefund(c, fixture, itemId, {
      status: "requested",
      amountBob: "50.00",
    });

    const result = await refundFailedItemToWallet(depsFor(c, admin), { orderItemId: itemId });
    assert.equal(result.ok, true, JSON.stringify(result));
    if (!result.ok) return;
    assert.equal(result.data.refundId, refundId);
    assert.equal(result.data.amountBob, "50.00");
    assert.equal(result.data.orderStatus, "completed");

    const rows = await c.query<{
      id: string;
      status: string;
      destination: string;
      approved_by: string;
      processed_by: string;
    }>(
      `SELECT id::text AS id, status, destination, approved_by::text AS approved_by,
              processed_by::text AS processed_by
       FROM refunds WHERE order_item_id = $1`,
      [itemId],
    );
    assert.equal(rows.rowCount, 1);
    assert.equal(rows.rows[0].id, refundId);
    assert.equal(rows.rows[0].status, "done");
    assert.equal(rows.rows[0].destination, "wallet");
    assert.equal(rows.rows[0].approved_by, admin.userId);
    assert.equal(rows.rows[0].processed_by, admin.userId);

    const ledger = await c.query<{ amount: string; idempotency_key: string }>(
      `SELECT amount_usd::text AS amount, idempotency_key FROM wallet_ledger WHERE refund_id = $1`,
      [refundId],
    );
    assert.equal(ledger.rowCount, 1);
    assert.equal(ledger.rows[0].amount, "7.18");
    assert.equal(ledger.rows[0].idempotency_key, `refund:${refundId}`);

    const wallet = await c.query<{ balance: string }>(
      `SELECT balance_usd::text AS balance FROM wallets WHERE user_id = $1`,
      [userId],
    );
    assert.equal(wallet.rows[0]?.balance, "7.18");
  });
});

test("S9: reutiliza refund approved preservando approved_by original", { skip: !available }, async () => {
  const pool = await testPool();
  await withTestTransaction(pool, async (c) => {
    const admin = await seedAdmin(c);
    const originalApprover = await seedAdmin(c);
    const userId = await seedUser(c);
    const fixture = await seedOrder(c, {
      userId,
      items: [{ fulfillmentType: "provider_code", lineTotal: "20.00" }],
    });
    const itemId = fixture.itemIds[0] as string;
    const refundId = await seedActiveRefund(c, fixture, itemId, {
      status: "approved",
      amountBob: "20.00",
      approvedBy: originalApprover.userId,
    });

    const result = await refundFailedItemToWallet(depsFor(c, admin), { orderItemId: itemId });
    assert.equal(result.ok, true, JSON.stringify(result));
    if (!result.ok) return;
    assert.equal(result.data.refundId, refundId);

    const row = await c.query<{ status: string; approved_by: string; processed_by: string }>(
      `SELECT status, approved_by::text AS approved_by, processed_by::text AS processed_by
       FROM refunds WHERE id = $1`,
      [refundId],
    );
    assert.equal(row.rows[0].status, "done");
    assert.equal(row.rows[0].approved_by, originalApprover.userId);
    assert.equal(row.rows[0].processed_by, admin.userId);
  });
});

test("S9 pedido mixto: sigue fulfilling/needs_attention y el chat manual abierto no se cierra ni se auto-abre otro", { skip: !available }, async () => {
  const pool = await testPool();
  await withTestTransaction(pool, async (c) => {
    const admin = await seedAdmin(c);
    const userId = await seedUser(c);
    const fixture = await seedOrder(c, {
      userId,
      status: "fulfilling",
      needsAttention: true,
      items: [
        { fulfillmentType: "provider_code", lineTotal: "10.00" },
        { fulfillmentType: "provider_topup", lineTotal: "10.00" },
        { fulfillmentType: "manual_chat", fulfillmentStatus: "awaiting_manual", lineTotal: "10.00" },
      ],
    });
    const [targetId, remainingFailedId, manualId] = fixture.itemIds as [string, string, string];
    const conversationId = await seedManualConversation(c, {
      orderId: fixture.orderId,
      orderItemId: manualId,
      userId,
    });

    const result = await refundFailedItemToWallet(depsFor(c, admin), { orderItemId: targetId });
    assert.equal(result.ok, true, JSON.stringify(result));
    if (!result.ok) return;
    assert.equal(result.data.amountBob, "10.00");
    assert.equal(result.data.orderStatus, "fulfilling");

    const refund = await c.query<{ status: string }>(`SELECT status FROM refunds WHERE id = $1`, [
      result.data.refundId,
    ]);
    assert.equal(refund.rows[0].status, "done");

    const items = await c.query<{ id: string; fulfillment_status: string }>(
      `SELECT id::text AS id, fulfillment_status FROM order_items WHERE order_id = $1`,
      [fixture.orderId],
    );
    const byId = new Map(items.rows.map((row) => [row.id, row.fulfillment_status]));
    assert.equal(byId.get(targetId), "cancelled");
    assert.equal(byId.get(remainingFailedId), "failed");
    assert.equal(byId.get(manualId), "awaiting_manual");

    const order = await c.query<{ status: string; needs_attention: boolean; completed_at: string | null }>(
      `SELECT status, needs_attention, completed_at::text AS completed_at FROM orders WHERE id = $1`,
      [fixture.orderId],
    );
    assert.equal(order.rows[0].status, "fulfilling");
    assert.equal(order.rows[0].needs_attention, true);
    assert.equal(order.rows[0].completed_at, null);

    const conversations = await c.query<{ id: string; status: string }>(
      `SELECT id::text AS id, status FROM conversations WHERE order_id = $1`,
      [fixture.orderId],
    );
    assert.equal(conversations.rowCount, 1);
    assert.equal(conversations.rows[0].id, conversationId);
    assert.equal(conversations.rows[0].status, "open");
  });
});

test("S9: cierra el hilo manual_request abierto cuando ya no quedan ítems awaiting_manual", { skip: !available }, async () => {
  const pool = await testPool();
  await withTestTransaction(pool, async (c) => {
    const admin = await seedAdmin(c);
    const userId = await seedUser(c);
    const fixture = await seedOrder(c, {
      userId,
      status: "fulfilling",
      items: [{ fulfillmentType: "provider_code", lineTotal: "35.00" }],
    });
    const itemId = fixture.itemIds[0] as string;
    const conversationId = await seedManualConversation(c, {
      orderId: fixture.orderId,
      orderItemId: itemId,
      userId,
    });

    const result = await refundFailedItemToWallet(depsFor(c, admin), { orderItemId: itemId });
    assert.equal(result.ok, true, JSON.stringify(result));
    if (!result.ok) return;

    const conversations = await c.query<{
      id: string;
      status: string;
      closed_by_type: string | null;
      closed_at: string | null;
    }>(
      `SELECT id::text AS id, status, closed_by_type, closed_at::text AS closed_at
       FROM conversations WHERE order_id = $1`,
      [fixture.orderId],
    );
    assert.equal(conversations.rowCount, 1);
    assert.equal(conversations.rows[0].id, conversationId);
    assert.equal(conversations.rows[0].status, "closed");
    assert.equal(conversations.rows[0].closed_by_type, "system");
    assert.ok(conversations.rows[0].closed_at);

    const closedAudit = await c.query(
      `SELECT 1 FROM audit_log WHERE action = 'chat.conversation_closed' AND entity_id = $1`,
      [conversationId],
    );
    assert.equal(closedAudit.rowCount, 1);

    const order = await c.query<{ status: string; completed_at: string | null }>(
      `SELECT status, completed_at::text AS completed_at FROM orders WHERE id = $1`,
      [fixture.orderId],
    );
    assert.equal(order.rows[0].status, "completed");
    assert.ok(order.rows[0].completed_at);
  });
});

test("S9 invitado: error claro 409 sin refunds, sin crédito y sin tocar ítem/pedido", { skip: !available }, async () => {
  const pool = await testPool();
  await withTestTransaction(pool, async (c) => {
    const admin = await seedAdmin(c);
    const fixture = await seedOrder(c, {
      userId: null,
      items: [{ fulfillmentType: "provider_code", lineTotal: "42.00" }],
    });
    const itemId = fixture.itemIds[0] as string;

    const result = await refundFailedItemToWallet(depsFor(c, admin), { orderItemId: itemId });
    assert.equal(result.ok, false);
    if (result.ok) return;
    assert.equal(result.error.code, REFUND_ACTION_NOT_ALLOWED);
    assert.equal(ERROR_HTTP_STATUS[REFUND_ACTION_NOT_ALLOWED], 409);

    const refunds = await c.query(`SELECT 1 FROM refunds WHERE order_item_id = $1`, [itemId]);
    assert.equal(refunds.rowCount, 0);
    const ledger = await c.query(`SELECT 1 FROM wallet_ledger WHERE order_id = $1`, [fixture.orderId]);
    assert.equal(ledger.rowCount, 0);
    const item = await c.query<{ fulfillment_status: string }>(
      `SELECT fulfillment_status FROM order_items WHERE id = $1`,
      [itemId],
    );
    assert.equal(item.rows[0].fulfillment_status, "failed");
    const order = await c.query<{ status: string }>(`SELECT status FROM orders WHERE id = $1`, [
      fixture.orderId,
    ]);
    assert.equal(order.rows[0].status, "paid");
    const audit = await c.query(`SELECT 1 FROM audit_log WHERE entity_type = 'order_item' AND entity_id = $1`, [
      itemId,
    ]);
    assert.equal(audit.rowCount, 0);
  });
});

test("S9: ítem no fallido o de fulfillment no-proveedor ⇒ 409 sin escrituras", { skip: !available }, async () => {
  const pool = await testPool();
  await withTestTransaction(pool, async (c) => {
    const admin = await seedAdmin(c);
    const userId = await seedUser(c);

    const ownStockFixture = await seedOrder(c, {
      userId,
      items: [{ fulfillmentType: "own_stock", lineTotal: "15.00" }],
    });
    const ownStockItemId = ownStockFixture.itemIds[0] as string;
    const ownStock = await refundFailedItemToWallet(depsFor(c, admin), {
      orderItemId: ownStockItemId,
    });
    assert.equal(ownStock.ok, false);
    if (!ownStock.ok) {
      assert.equal(ownStock.error.code, REFUND_ACTION_NOT_ALLOWED);
      assert.equal(ERROR_HTTP_STATUS[REFUND_ACTION_NOT_ALLOWED], 409);
    }

    const pendingFixture = await seedOrder(c, {
      userId,
      items: [
        {
          fulfillmentType: "provider_code",
          fulfillmentStatus: "pending",
          lineTotal: "25.00",
        },
      ],
    });
    const pendingItemId = pendingFixture.itemIds[0] as string;
    const pending = await refundFailedItemToWallet(depsFor(c, admin), {
      orderItemId: pendingItemId,
    });
    assert.equal(pending.ok, false);
    if (!pending.ok) {
      assert.equal(pending.error.code, REFUND_ACTION_NOT_ALLOWED);
    }

    for (const [orderId, itemId] of [
      [ownStockFixture.orderId, ownStockItemId],
      [pendingFixture.orderId, pendingItemId],
    ] as const) {
      const refunds = await c.query(`SELECT 1 FROM refunds WHERE order_item_id = $1`, [itemId]);
      assert.equal(refunds.rowCount, 0);
      const ledger = await c.query(`SELECT 1 FROM wallet_ledger WHERE order_id = $1`, [orderId]);
      assert.equal(ledger.rowCount, 0);
      const audit = await c.query(
        `SELECT 1 FROM audit_log WHERE action = 'entrega.refund_failed_item' AND entity_id = $1`,
        [itemId],
      );
      assert.equal(audit.rowCount, 0);
    }
  });
});

test("S9 panel de fallos: DTO allowlist expone ítem, producto y capacidad de reembolso (registrado vs invitado)", { skip: !available }, async () => {
  const pool = await testPool();
  await withTestTransaction(pool, async (c) => {
    const admin = await seedAdmin(c);
    const userId = await seedUser(c);
    const registered = await seedOrder(c, {
      userId,
      items: [{ fulfillmentType: "provider_code", lineTotal: "18.00", productTitle: "Recarga" }],
    });
    const guest = await seedOrder(c, {
      userId: null,
      items: [{ fulfillmentType: "provider_topup", lineTotal: "12.00", productTitle: "Saldo" }],
    });
    const seedProviderFailure = async (orderItemId: string, provider = "centralone") => {
      const inserted = await c.query<{ id: string }>(
        `INSERT INTO provider_orders (
           order_item_id, provider, idempotency_key, status, last_error, retry_count
         ) VALUES ($1, $2, $3, 'failed', 'proveedor caído', 2)
         RETURNING id`,
        [orderItemId, provider, `idem-${randomUUID()}`],
      );
      return inserted.rows[0].id;
    };
    const registeredFailureId = await seedProviderFailure(registered.itemIds[0] as string);
    const guestFailureId = await seedProviderFailure(guest.itemIds[0] as string);

    const listed = await listProviderFailures(c, { limit: 100 });
    const registeredRow = listed.find((row) => row.id === registeredFailureId);
    assert.ok(registeredRow);
    assert.equal(registeredRow.orderItemId, registered.itemIds[0]);
    assert.equal(registeredRow.orderPublicCode, registered.orderCode);
    assert.match(registeredRow.productTitle ?? "", /^Recarga /);
    assert.equal(registeredRow.isProviderFailure, true);
    assert.equal(registeredRow.canWalletRefund, true);
    assert.equal(registeredRow.isGuestOrder, false);
    assert.equal(registeredRow.refundStatus, null);

    const guestRow = listed.find((row) => row.id === guestFailureId);
    assert.ok(guestRow);
    assert.equal(guestRow.isProviderFailure, true);
    assert.equal(guestRow.canWalletRefund, false);
    assert.equal(guestRow.isGuestOrder, true);

    const result = await refundFailedItemToWallet(depsFor(c, admin), {
      orderItemId: registered.itemIds[0] as string,
    });
    assert.equal(result.ok, true, JSON.stringify(result));

    const afterRefund = await getProviderFailure(c, registeredFailureId);
    assert.ok(afterRefund);
    assert.equal(afterRefund.refundStatus, "done");
    assert.equal(afterRefund.isProviderFailure, false);
    assert.equal(afterRefund.canWalletRefund, false);
    assert.equal(afterRefund.isGuestOrder, false);
  });
});

test("S9 concurrencia real: dos llamadas simultáneas al mismo ítem ⇒ un solo crédito y un solo estado", { skip: !available }, async () => {
  const pool = await testPool();
  const adminId = "00000000-0000-4000-8000-0000000000a9";
  const admin: SessionDTO = { userId: adminId, role: "admin" };
  await pool.query(
    `INSERT INTO users (id, email, password_hash, role)
     VALUES ($1, 'admin-refund-failed-concurrency@test.local', 'x', 'admin')
     ON CONFLICT (id) DO NOTHING`,
    [adminId],
  );
  const userId = await seedUser(pool);
  const fixture = await seedOrder(pool, {
    userId,
    items: [{ fulfillmentType: "provider_code", lineTotal: "69.60" }],
  });
  const itemId = fixture.itemIds[0] as string;
  let refundId: string | null = null;

  const cleanup = async () => {
    if (refundId) {
      await pool.query(`DELETE FROM jobs WHERE dedup_key = $1`, [`refund:${refundId}:done`]);
    }
    await pool.query(`ALTER TABLE wallet_ledger DISABLE TRIGGER trg_wallet_ledger_append_only`);
    try {
      await pool.query(`DELETE FROM wallet_ledger WHERE order_id = $1`, [fixture.orderId]);
    } finally {
      await pool.query(`ALTER TABLE wallet_ledger ENABLE TRIGGER trg_wallet_ledger_append_only`);
    }
    await pool.query(`DELETE FROM refunds WHERE order_id = $1`, [fixture.orderId]);
    await pool.query(`DELETE FROM conversations WHERE order_id = $1`, [fixture.orderId]);
    await pool.query(`DELETE FROM payments WHERE order_id = $1`, [fixture.orderId]);
    await pool.query(`DELETE FROM order_items WHERE order_id = $1`, [fixture.orderId]);
    await pool.query(`DELETE FROM orders WHERE id = $1`, [fixture.orderId]);
    await pool.query(`DELETE FROM wallets WHERE user_id = $1`, [userId]);
    await pool.query(`DELETE FROM users WHERE id = $1`, [userId]);
    await pool.query(`DELETE FROM product_variants WHERE id = ANY($1::uuid[])`, [fixture.variantIds]);
    await pool.query(`DELETE FROM products WHERE id = ANY($1::uuid[])`, [fixture.productIds]);
    await pool.query(`DELETE FROM provider_variants WHERE id = ANY($1::uuid[])`, [
      fixture.providerVariantIds,
    ]);
  };

  try {
    const run = () =>
      refundFailedItemToWallet(realDeps(pool, admin), { orderItemId: itemId });
    const [a, b] = await Promise.all([run(), run()]);
    const successes = [a, b].filter((result) => result.ok);
    assert.equal(successes.length, 1, JSON.stringify({ a, b }));
    const failure = [a, b].find((result) => !result.ok);
    assert.ok(failure && !failure.ok);
    if (failure && !failure.ok) {
      assert.equal(failure.error.code, REFUND_ALREADY_DONE);
    }

    const refunds = await pool.query<{
      id: string;
      status: string;
      destination: string;
      amount_bob: string;
    }>(
      `SELECT id::text AS id, status, destination, amount_bob::text AS amount_bob
       FROM refunds WHERE order_item_id = $1`,
      [itemId],
    );
    assert.equal(refunds.rowCount, 1);
    assert.equal(refunds.rows[0]?.status, "done");
    assert.equal(refunds.rows[0]?.destination, "wallet");
    assert.equal(refunds.rows[0]?.amount_bob, "69.60");
    const createdRefundId = refunds.rows[0]?.id as string;
    refundId = createdRefundId;

    const ledger = await pool.query<{ count: number; total: string }>(
      `SELECT count(*)::int AS count, COALESCE(SUM(amount_usd), 0)::text AS total
       FROM wallet_ledger WHERE refund_id = $1 AND entry_type = 'refund_credit'`,
      [createdRefundId],
    );
    assert.equal(ledger.rows[0]?.count, 1);
    assert.equal(ledger.rows[0]?.total, "10.00");

    const wallet = await pool.query<{ balance: string }>(
      `SELECT balance_usd::text AS balance FROM wallets WHERE user_id = $1`,
      [userId],
    );
    assert.equal(wallet.rows[0]?.balance, "10.00");

    const item = await pool.query<{ fulfillment_status: string }>(
      `SELECT fulfillment_status FROM order_items WHERE id = $1`,
      [itemId],
    );
    assert.equal(item.rows[0]?.fulfillment_status, "cancelled");

    const order = await pool.query<{ status: string; completed_at: string | null }>(
      `SELECT status, completed_at::text AS completed_at FROM orders WHERE id = $1`,
      [fixture.orderId],
    );
    assert.equal(order.rows[0]?.status, "completed");
    assert.ok(order.rows[0]?.completed_at);

    const audit = await pool.query(
      `SELECT 1 FROM audit_log WHERE action = 'entrega.refund_failed_item' AND entity_id = $1`,
      [itemId],
    );
    assert.equal(audit.rowCount, 1);

    // Segunda llamada secuencial: sigue sin duplicar asiento ni refund.
    const sequential = await refundFailedItemToWallet(realDeps(pool, admin), {
      orderItemId: itemId,
    });
    assert.equal(sequential.ok, false);
    if (!sequential.ok) assert.equal(sequential.error.code, REFUND_ALREADY_DONE);
    const ledgerAfter = await pool.query<{ count: number }>(
      `SELECT count(*)::int AS count FROM wallet_ledger WHERE refund_id = $1`,
      [createdRefundId],
    );
    assert.equal(ledgerAfter.rows[0]?.count, 1);
  } finally {
    await cleanup();
  }
});

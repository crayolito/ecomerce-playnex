/**
 * U10 — `requestRefund` del chat (reembolso por ítem, sin dinero) sobre
 * `playnex_test` (gated). Cubre guardas de participación, ítem, contacto del
 * invitado, compuerta antifraude, auditoría de ítem entregado e idempotencia.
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
import { BusinessError } from "../../src/lib/errors/problem.ts";
import { generateOpaqueToken } from "../../src/lib/tokens/opaque-token.ts";
import {
  CHAT_REFUND_LIMIT,
  requestRefund,
  type RequestRefundView,
} from "../../src/features/chat/application/request-refund.ts";
import { createPaymentRefundPort } from "../../src/features/chat/infra/payment-refund-adapter.ts";
import { createAntifraudOrderReleasePort } from "../../src/features/antifraud/adapters/order-release-port.ts";
import type { OrderReleasePort } from "../../src/features/payments/ports/order-release-port.ts";
import type { PaymentRefundPort } from "../../src/features/chat/ports/payment-refund-port.ts";
import type { ChatViewer } from "../../src/features/chat/domain/types.ts";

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

/** Compuertas controlables para el adapter real del chat (casos 1–15). */
const releasedPort: OrderReleasePort = {
  isReleasedForRefund: async () => true,
};

function chatPort(c: PoolClient, release: OrderReleasePort = releasedPort): PaymentRefundPort {
  return createPaymentRefundPort(c, release);
}

function rejectsWith(code: string) {
  return (error: unknown): boolean =>
    error instanceof BusinessError && error.code === code;
}

/** Suma decimales de 2 cifras en centavos (sin `Number`). */
function sumAmounts(values: string[]): string {
  const cents = values.reduce((acc, value) => {
    const [int, frac = ""] = value.split(".");
    return acc + BigInt(int) * BigInt(100) + BigInt(frac.padEnd(2, "0"));
  }, BigInt(0));
  return `${cents / BigInt(100)}.${(cents % BigInt(100)).toString().padStart(2, "0")}`;
}

async function seedUser(c: PoolClient): Promise<string> {
  const id = randomUUID();
  await c.query(
    `INSERT INTO users (id, email, password_hash, role) VALUES ($1, $2, 'x', 'customer')`,
    [id, `u-${id}@test.local`],
  );
  return id;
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
  userId: string | null;
  orderId: string;
  paymentId: string;
  itemIds: string[];
  conversationId: string;
  otherConversationId: string | null;
  guestToken: string | null;
};

async function seedFixture(
  c: PoolClient,
  opts: {
    registered: boolean;
    lineTotals: string[];
    deliveredFirstItem?: boolean;
    withOtherConversation?: boolean;
  },
): Promise<Fixture> {
  const userId = opts.registered ? await seedUser(c) : null;
  const guestEmail = opts.registered
    ? null
    : `g-${randomUUID().slice(0, 8)}@example.com`;
  const total = sumAmounts(opts.lineTotals);

  const order = await c.query<{ id: string }>(
    `INSERT INTO orders
       (user_id, guest_email, buyer_type, status, currency, subtotal, total,
        price_audience, fx_rate_to_bob, paid_at)
     VALUES ($1, $2, $3, 'paid', 'BOB', $4::numeric, $4::numeric, 'client', 6.96, now())
     RETURNING id`,
    [userId, guestEmail, opts.registered ? "customer" : "guest", total],
  );
  const orderId = order.rows[0].id;
  const variantId = await seedVariant(c);

  const itemIds: string[] = [];
  for (const [index, lineTotal] of opts.lineTotals.entries()) {
    const fulfillmentStatus =
      index === 0 && opts.deliveredFirstItem ? "delivered" : "reserved";
    const item = await c.query<{ id: string }>(
      `INSERT INTO order_items
         (order_id, variant_id, product_title, variant_name, fulfillment_type,
          quantity, list_price, unit_price, line_total, fulfillment_status)
       VALUES ($1, $2, 'P', 'v', 'own_stock', 1, $3::numeric, $3::numeric, $3::numeric, $4)
       RETURNING id`,
      [orderId, variantId, lineTotal, fulfillmentStatus],
    );
    itemIds.push(item.rows[0].id);
  }

  const payment = await c.query<{ id: string }>(
    `INSERT INTO payments
       (order_id, method_code, status, currency, amount_expected,
        amount_received, amount_bob, confirmed_at)
     VALUES ($1, 'qr_bob', 'confirmed', 'BOB', $2::numeric, $2::numeric, $2::numeric, now())
     RETURNING id`,
    [orderId, total],
  );

  const token = opts.registered ? null : generateOpaqueToken();
  const conversation = await c.query<{ id: string }>(
    `INSERT INTO conversations
       (user_id, guest_email, order_id, topic, status, access_token_hash)
     VALUES ($1, $2, $3, 'order_issue', 'open', $4)
     RETURNING id`,
    [userId, guestEmail, orderId, token ? token.hash : null],
  );

  let otherConversationId: string | null = null;
  if (opts.withOtherConversation) {
    const otherToken = generateOpaqueToken();
    const other = await c.query<{ id: string }>(
      `INSERT INTO conversations
         (user_id, guest_email, order_id, order_item_id, topic, status, access_token_hash)
       VALUES ($1, $2, $3, $4, 'manual_request', 'open', $5)
       RETURNING id`,
      [userId, guestEmail, orderId, itemIds[0], otherToken.hash],
    );
    otherConversationId = other.rows[0].id;
  }

  return {
    userId,
    orderId,
    paymentId: payment.rows[0].id,
    itemIds,
    conversationId: conversation.rows[0].id,
    otherConversationId,
    guestToken: token ? token.plaintext : null,
  };
}

function viewerFor(fixture: Fixture): ChatViewer {
  if (fixture.userId !== null) {
    return { kind: "user", userId: fixture.userId, role: "customer" };
  }
  const token = fixture.guestToken;
  assert.ok(token);
  return { kind: "guest", token };
}

test(
  "registrado: requested sin dinero ni mensajes y un job de outbox sin motivo",
  { skip: gated },
  async () => {
    const pool = await testPool();
    await withTestTransaction(pool, async (c) => {
      const fixture = await seedFixture(c, { registered: true, lineTotals: ["30.00"] });
      const note = "no me sirvió el producto";
      const view = await requestRefund(c, {
        conversationId: fixture.conversationId,
        orderItemId: fixture.itemIds[0],
        note,
        viewer: viewerFor(fixture),
        port: chatPort(c),
      });

      assert.equal(view.status, "requested");
      assert.equal(view.orderItemId, fixture.itemIds[0]);

      const refund = await c.query<{
        status: string;
        conversation_id: string;
        order_item_id: string;
        reason: string | null;
        amount_bob: string;
        destination: string;
      }>(
        `SELECT status, conversation_id, order_item_id, reason,
                amount_bob::text AS amount_bob, destination
         FROM refunds WHERE id = $1`,
        [view.refundId],
      );
      assert.equal(refund.rowCount, 1);
      const row = refund.rows[0];
      assert.equal(row.status, "requested");
      assert.equal(row.conversation_id, fixture.conversationId);
      assert.equal(row.order_item_id, fixture.itemIds[0]);
      assert.equal(row.reason, note);
      assert.equal(row.amount_bob, "30.00");
      assert.equal(row.destination, "wallet");

      const ledger = await c.query(`SELECT 1 FROM wallet_ledger WHERE refund_id = $1`, [
        view.refundId,
      ]);
      assert.equal(ledger.rowCount, 0);
      const done = await c.query(
        `SELECT 1 FROM refunds WHERE order_id = $1 AND status = 'done'`,
        [fixture.orderId],
      );
      assert.equal(done.rowCount, 0);
      const messages = await c.query<{ n: number }>(
        `SELECT count(*)::int AS n FROM messages`,
      );
      assert.equal(messages.rows[0].n, 0);

      const jobs = await c.query<{
        dedup_key: string;
        payload: Record<string, unknown>;
      }>(`SELECT dedup_key, payload FROM jobs WHERE dedup_key = $1`, [
        `refund:${view.refundId}:requested`,
      ]);
      assert.equal(jobs.rowCount, 1);
      assert.equal(jobs.rows[0].payload.status, "requested");
      assert.equal(JSON.stringify(jobs.rows[0].payload).includes(note), false);
    });
  },
);

test(
  "invitado: guestWhatsapp válido persiste y no aparece en logs ni en la respuesta",
  { skip: gated },
  async () => {
    const pool = await testPool();
    await withTestTransaction(pool, async (c) => {
      const fixture = await seedFixture(c, { registered: false, lineTotals: ["20.00"] });
      const whatsapp = "+59171234567";

      const captured: string[] = [];
      const originals = {
        log: console.log,
        warn: console.warn,
        error: console.error,
      };
      const grab = (...args: unknown[]): void => {
        captured.push(args.map((arg) => String(arg)).join(" "));
      };
      console.log = grab;
      console.warn = grab;
      console.error = grab;

      let view: RequestRefundView | null = null;
      try {
        view = await requestRefund(c, {
          conversationId: fixture.conversationId,
          orderItemId: fixture.itemIds[0],
          viewer: viewerFor(fixture),
          port: chatPort(c),
          guestWhatsapp: whatsapp,
        });
      } finally {
        console.log = originals.log;
        console.warn = originals.warn;
        console.error = originals.error;
      }

      assert.ok(view);
      assert.equal(JSON.stringify(view).includes(whatsapp), false);

      const refund = await c.query<{ guest_whatsapp: string | null; destination: string }>(
        `SELECT guest_whatsapp, destination FROM refunds WHERE id = $1`,
        [view.refundId],
      );
      assert.equal(refund.rows[0].guest_whatsapp, whatsapp);
      assert.equal(refund.rows[0].destination, "original_method");
      assert.equal(captured.some((line) => line.includes(whatsapp)), false);
    });
  },
);

test(
  "invitado sin guestWhatsapp: se persiste NULL",
  { skip: gated },
  async () => {
    const pool = await testPool();
    await withTestTransaction(pool, async (c) => {
      const fixture = await seedFixture(c, { registered: false, lineTotals: ["12.00"] });
      const view = await requestRefund(c, {
        conversationId: fixture.conversationId,
        orderItemId: fixture.itemIds[0],
        viewer: viewerFor(fixture),
        port: chatPort(c),
      });
      const refund = await c.query<{ guest_whatsapp: string | null }>(
        `SELECT guest_whatsapp FROM refunds WHERE id = $1`,
        [view.refundId],
      );
      assert.equal(refund.rows[0].guest_whatsapp, null);
    });
  },
);

test(
  "guestWhatsapp inválido (forma o largo): VALIDATION_FAILED y 0 filas",
  { skip: gated },
  async () => {
    const pool = await testPool();
    await withTestTransaction(pool, async (c) => {
      const fixture = await seedFixture(c, { registered: false, lineTotals: ["10.00"] });
      // El último excede el máximo E.164 (15 dígitos): 16 dígitos no matchean
      // AC-C14(b) `^\+[1-9][0-9]{7,14}$`. Los dos primeros muerden el ancla y
      // el mínimo del patrón.
      const invalid = [
        "123",
        "abc",
        "+1234",
        "abc+59171234567",
        "+5911234",
        "+1234567890123456",
      ];
      for (const guestWhatsapp of invalid) {
        await assert.rejects(
          requestRefund(c, {
            conversationId: fixture.conversationId,
            orderItemId: fixture.itemIds[0],
            viewer: viewerFor(fixture),
            port: chatPort(c),
            guestWhatsapp,
          }),
          rejectsWith("VALIDATION_FAILED"),
        );
      }
      const rows = await c.query(`SELECT 1 FROM refunds WHERE order_id = $1`, [
        fixture.orderId,
      ]);
      assert.equal(rows.rowCount, 0);
    });
  },
);

test(
  "guestWhatsapp en pedido de usuario registrado: VALIDATION_FAILED sin persistir",
  { skip: gated },
  async () => {
    const pool = await testPool();
    await withTestTransaction(pool, async (c) => {
      const fixture = await seedFixture(c, { registered: true, lineTotals: ["10.00"] });
      await assert.rejects(
        requestRefund(c, {
          conversationId: fixture.conversationId,
          orderItemId: fixture.itemIds[0],
          viewer: viewerFor(fixture),
          port: chatPort(c),
          guestWhatsapp: "+59171234567",
        }),
        rejectsWith("VALIDATION_FAILED"),
      );
      const rows = await c.query(`SELECT 1 FROM refunds WHERE order_id = $1`, [
        fixture.orderId,
      ]);
      assert.equal(rows.rowCount, 0);
    });
  },
);

test(
  "IDOR: usuario ajeno e invitado con token inválido ⇒ CHAT_NOT_PARTICIPANT",
  { skip: gated },
  async () => {
    const pool = await testPool();
    await withTestTransaction(pool, async (c) => {
      const fixture = await seedFixture(c, { registered: true, lineTotals: ["10.00"] });
      const foreignUser = await seedUser(c);

      await assert.rejects(
        requestRefund(c, {
          conversationId: fixture.conversationId,
          orderItemId: fixture.itemIds[0],
          viewer: { kind: "user", userId: foreignUser, role: "customer" },
          port: chatPort(c),
        }),
        rejectsWith("CHAT_NOT_PARTICIPANT"),
      );

      await assert.rejects(
        requestRefund(c, {
          conversationId: fixture.conversationId,
          orderItemId: fixture.itemIds[0],
          viewer: { kind: "guest", token: generateOpaqueToken().plaintext },
          port: chatPort(c),
        }),
        rejectsWith("CHAT_NOT_PARTICIPANT"),
      );

      const rows = await c.query(`SELECT 1 FROM refunds WHERE order_id = $1`, [
        fixture.orderId,
      ]);
      assert.equal(rows.rowCount, 0);
    });
  },
);

test(
  "ítem de otro pedido ⇒ REFUND_ITEM_NOT_IN_ORDER sin filas",
  { skip: gated },
  async () => {
    const pool = await testPool();
    await withTestTransaction(pool, async (c) => {
      const fixture = await seedFixture(c, { registered: true, lineTotals: ["10.00"] });
      const other = await seedFixture(c, { registered: true, lineTotals: ["5.00"] });

      await assert.rejects(
        requestRefund(c, {
          conversationId: fixture.conversationId,
          orderItemId: other.itemIds[0],
          viewer: viewerFor(fixture),
          port: chatPort(c),
        }),
        rejectsWith("REFUND_ITEM_NOT_IN_ORDER"),
      );

      const rows = await c.query(`SELECT 1 FROM refunds WHERE order_id = $1`, [
        fixture.orderId,
      ]);
      assert.equal(rows.rowCount, 0);
    });
  },
);

test(
  "antifraude sin decisión: REFUND_ORDER_NOT_RELEASED, 0 filas y copy genérico",
  { skip: gated },
  async () => {
    const pool = await testPool();
    await withTestTransaction(pool, async (c) => {
      const fixture = await seedFixture(c, { registered: true, lineTotals: ["10.00"] });

      let failure: unknown;
      try {
        await requestRefund(c, {
          conversationId: fixture.conversationId,
          orderItemId: fixture.itemIds[0],
          viewer: viewerFor(fixture),
          port: createPaymentRefundPort(c, createAntifraudOrderReleasePort()),
        });
      } catch (error) {
        failure = error;
      }

      if (!(failure instanceof BusinessError)) {
        assert.fail("se esperaba un BusinessError");
      }
      assert.equal(failure.code, "REFUND_ORDER_NOT_RELEASED");
      assert.equal(/antifraude|retenci|revisi/i.test(failure.message), false);

      const rows = await c.query(`SELECT 1 FROM refunds WHERE order_id = $1`, [
        fixture.orderId,
      ]);
      assert.equal(rows.rowCount, 0);
      const jobs = await c.query(`SELECT 1 FROM jobs WHERE payload->>'status' = 'requested'`);
      assert.equal(jobs.rowCount, 0);
    });
  },
);

test(
  "antifraude liberado (assessment normal): requested",
  { skip: gated },
  async () => {
    const pool = await testPool();
    await withTestTransaction(pool, async (c) => {
      const fixture = await seedFixture(c, { registered: true, lineTotals: ["10.00"] });
      await c.query(
        `INSERT INTO fraud_decisions (order_id, kind, outcome) VALUES ($1, 'assessment', 'normal')`,
        [fixture.orderId],
      );

      const view = await requestRefund(c, {
        conversationId: fixture.conversationId,
        orderItemId: fixture.itemIds[0],
        viewer: viewerFor(fixture),
        port: createPaymentRefundPort(c, createAntifraudOrderReleasePort()),
      });
      assert.equal(view.status, "requested");

      const rows = await c.query<{ status: string }>(
        `SELECT status FROM refunds WHERE order_id = $1`,
        [fixture.orderId],
      );
      assert.equal(rows.rowCount, 1);
      assert.equal(rows.rows[0].status, "requested");
    });
  },
);

test(
  "ítem entregado: requested + audit chat.refund.admin_required",
  { skip: gated },
  async () => {
    const pool = await testPool();
    await withTestTransaction(pool, async (c) => {
      const fixture = await seedFixture(c, {
        registered: true,
        lineTotals: ["10.00"],
        deliveredFirstItem: true,
      });

      const view = await requestRefund(c, {
        conversationId: fixture.conversationId,
        orderItemId: fixture.itemIds[0],
        viewer: viewerFor(fixture),
        port: chatPort(c),
      });
      assert.equal(view.status, "requested");

      const audit = await c.query<{
        action: string;
        entity_type: string;
        entity_id: string;
        actor_user_id: string | null;
        after: Record<string, unknown> | null;
      }>(
        `SELECT action, entity_type, entity_id, actor_user_id, after
         FROM audit_log WHERE action = 'chat.refund.admin_required'`,
      );
      assert.equal(audit.rowCount, 1);
      assert.equal(audit.rows[0].entity_type, "refund");
      assert.equal(audit.rows[0].entity_id, view.refundId);
      assert.equal(audit.rows[0].actor_user_id, fixture.userId);
      assert.equal(audit.rows[0].after?.orderItemId, fixture.itemIds[0]);
    });
  },
);

test(
  "idempotente por conversación + ítem: mismo refundId, 1 fila y 1 job",
  { skip: gated },
  async () => {
    const pool = await testPool();
    await withTestTransaction(pool, async (c) => {
      const fixture = await seedFixture(c, { registered: true, lineTotals: ["10.00"] });
      const first = await requestRefund(c, {
        conversationId: fixture.conversationId,
        orderItemId: fixture.itemIds[0],
        viewer: viewerFor(fixture),
        port: chatPort(c),
      });
      const second = await requestRefund(c, {
        conversationId: fixture.conversationId,
        orderItemId: fixture.itemIds[0],
        viewer: viewerFor(fixture),
        port: chatPort(c),
      });

      assert.equal(second.refundId, first.refundId);
      const rows = await c.query(`SELECT 1 FROM refunds WHERE order_id = $1`, [
        fixture.orderId,
      ]);
      assert.equal(rows.rowCount, 1);
      const jobs = await c.query(`SELECT 1 FROM jobs WHERE dedup_key = $1`, [
        `refund:${first.refundId}:requested`,
      ]);
      assert.equal(jobs.rowCount, 1);
    });
  },
);

test(
  "mismo ítem desde otra conversación abierta ⇒ REFUND_ITEM_ALREADY_ACTIVE",
  { skip: gated },
  async () => {
    const pool = await testPool();
    await withTestTransaction(pool, async (c) => {
      const fixture = await seedFixture(c, {
        registered: true,
        lineTotals: ["10.00"],
        withOtherConversation: true,
      });
      const otherConversationId = fixture.otherConversationId;
      assert.ok(otherConversationId);
      await requestRefund(c, {
        conversationId: fixture.conversationId,
        orderItemId: fixture.itemIds[0],
        viewer: viewerFor(fixture),
        port: chatPort(c),
      });

      await assert.rejects(
        requestRefund(c, {
          conversationId: otherConversationId,
          orderItemId: fixture.itemIds[0],
          viewer: viewerFor(fixture),
          port: chatPort(c),
        }),
        rejectsWith("REFUND_ITEM_ALREADY_ACTIVE"),
      );

      const rows = await c.query(`SELECT 1 FROM refunds WHERE order_id = $1`, [
        fixture.orderId,
      ]);
      assert.equal(rows.rowCount, 1);
    });
  },
);

test(
  "dos ítems distintos ⇒ 2 solicitudes independientes",
  { skip: gated },
  async () => {
    const pool = await testPool();
    await withTestTransaction(pool, async (c) => {
      const fixture = await seedFixture(c, {
        registered: true,
        lineTotals: ["10.00", "20.00"],
      });
      const first = await requestRefund(c, {
        conversationId: fixture.conversationId,
        orderItemId: fixture.itemIds[0],
        viewer: viewerFor(fixture),
        port: chatPort(c),
      });
      const second = await requestRefund(c, {
        conversationId: fixture.conversationId,
        orderItemId: fixture.itemIds[1],
        viewer: viewerFor(fixture),
        port: chatPort(c),
      });

      assert.notEqual(second.refundId, first.refundId);
      const rows = await c.query<{ order_item_id: string; amount_bob: string }>(
        `SELECT order_item_id, amount_bob::text AS amount_bob
         FROM refunds WHERE order_id = $1`,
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
  "reintento tras resolución: un rejected previo permite una fila nueva",
  { skip: gated },
  async () => {
    const pool = await testPool();
    await withTestTransaction(pool, async (c) => {
      const fixture = await seedFixture(c, { registered: true, lineTotals: ["10.00"] });
      const first = await requestRefund(c, {
        conversationId: fixture.conversationId,
        orderItemId: fixture.itemIds[0],
        viewer: viewerFor(fixture),
        port: chatPort(c),
      });
      await c.query(`UPDATE refunds SET status = 'rejected' WHERE id = $1`, [
        first.refundId,
      ]);

      const second = await requestRefund(c, {
        conversationId: fixture.conversationId,
        orderItemId: fixture.itemIds[0],
        viewer: viewerFor(fixture),
        port: chatPort(c),
      });

      assert.notEqual(second.refundId, first.refundId);
      const rows = await c.query<{ id: string; status: string }>(
        `SELECT id, status FROM refunds WHERE order_id = $1 ORDER BY created_at, id`,
        [fixture.orderId],
      );
      assert.equal(rows.rowCount, 2);
      assert.equal(
        rows.rows.find((row) => row.id === first.refundId)?.status,
        "rejected",
      );
      assert.equal(
        rows.rows.find((row) => row.id === second.refundId)?.status,
        "requested",
      );
    });
  },
);

test(
  "nota > 280 ⇒ CHAT_NOTE_INVALID sin filas",
  { skip: gated },
  async () => {
    const pool = await testPool();
    await withTestTransaction(pool, async (c) => {
      const fixture = await seedFixture(c, { registered: true, lineTotals: ["10.00"] });
      await assert.rejects(
        requestRefund(c, {
          conversationId: fixture.conversationId,
          orderItemId: fixture.itemIds[0],
          note: "x".repeat(281),
          viewer: viewerFor(fixture),
          port: chatPort(c),
        }),
        rejectsWith("CHAT_NOTE_INVALID"),
      );
      const rows = await c.query(`SELECT 1 FROM refunds WHERE order_id = $1`, [
        fixture.orderId,
      ]);
      assert.equal(rows.rowCount, 0);
    });
  },
);

test(
  "conversación cerrada ⇒ CHAT_CONVERSATION_CLOSED",
  { skip: gated },
  async () => {
    const pool = await testPool();
    await withTestTransaction(pool, async (c) => {
      const fixture = await seedFixture(c, { registered: true, lineTotals: ["10.00"] });
      await c.query(
        `UPDATE conversations SET status = 'closed', closed_at = now() WHERE id = $1`,
        [fixture.conversationId],
      );

      await assert.rejects(
        requestRefund(c, {
          conversationId: fixture.conversationId,
          orderItemId: fixture.itemIds[0],
          viewer: viewerFor(fixture),
          port: chatPort(c),
        }),
        rejectsWith("CHAT_CONVERSATION_CLOSED"),
      );
    });
  },
);

/**
 * Puerto espía: prueba que las guardas del chat cortan ANTES de llamar a Pagos
 * (mutante que salta una guarda no llega a producir una solicitud).
 */
function spyPort(): { port: PaymentRefundPort; calls: () => number } {
  let calls = 0;
  return {
    calls: () => calls,
    port: {
      async requestRefund() {
        calls += 1;
        return { kind: "requested", refundId: randomUUID() };
      },
    },
  };
}

test(
  "conversación inexistente ⇒ CHAT_CONVERSATION_NOT_FOUND y el puerto no se llama",
  { skip: gated },
  async () => {
    const pool = await testPool();
    await withTestTransaction(pool, async (c) => {
      const fixture = await seedFixture(c, { registered: true, lineTotals: ["10.00"] });
      const spy = spyPort();
      await assert.rejects(
        requestRefund(c, {
          conversationId: randomUUID(),
          orderItemId: fixture.itemIds[0],
          viewer: viewerFor(fixture),
          port: spy.port,
        }),
        rejectsWith("CHAT_CONVERSATION_NOT_FOUND"),
      );
      assert.equal(spy.calls(), 0);
    });
  },
);

test(
  "conversación general (sin pedido) ⇒ CHAT_TOPIC_INVALID sin tocar Pagos",
  { skip: gated },
  async () => {
    const pool = await testPool();
    await withTestTransaction(pool, async (c) => {
      const fixture = await seedFixture(c, { registered: true, lineTotals: ["10.00"] });
      const userId = fixture.userId;
      assert.ok(userId);
      const general = await c.query<{ id: string }>(
        `INSERT INTO conversations (user_id, topic, status)
         VALUES ($1, 'general', 'open') RETURNING id`,
        [userId],
      );
      const spy = spyPort();
      await assert.rejects(
        requestRefund(c, {
          conversationId: general.rows[0].id,
          orderItemId: fixture.itemIds[0],
          viewer: viewerFor(fixture),
          port: spy.port,
        }),
        rejectsWith("CHAT_TOPIC_INVALID"),
      );
      assert.equal(spy.calls(), 0);
    });
  },
);

test(
  "rate limit: 10 solicitudes por minuto por actor ⇒ CHAT_RATE_LIMITED",
  { skip: gated },
  async () => {
    const pool = await testPool();
    await withTestTransaction(pool, async (c) => {
      const fixture = await seedFixture(c, { registered: true, lineTotals: ["10.00"] });
      const call = () =>
        requestRefund(c, {
          conversationId: fixture.conversationId,
          orderItemId: fixture.itemIds[0],
          viewer: viewerFor(fixture),
          port: chatPort(c),
        });
      for (let i = 0; i < CHAT_REFUND_LIMIT; i += 1) await call();
      await assert.rejects(call(), rejectsWith("CHAT_RATE_LIMITED"));
    });
  },
);

test(
  "rate limit: dos participantes de la misma solicitud no comparten cupo",
  { skip: gated },
  async () => {
    const pool = await testPool();
    await withTestTransaction(pool, async (c) => {
      const fixture = await seedFixture(c, { registered: true, lineTotals: ["10.00"] });
      const owner = viewerFor(fixture);
      const admin: ChatViewer = { kind: "user", userId: randomUUID(), role: "admin" };
      const call = (viewer: ChatViewer) =>
        requestRefund(c, {
          conversationId: fixture.conversationId,
          orderItemId: fixture.itemIds[0],
          viewer,
          port: chatPort(c),
        });
      // 6 + 5 = 11 solicitudes en el mismo minuto, pero 2 actores: ni una 429.
      for (let i = 0; i < 6; i += 1) await call(owner);
      for (let i = 0; i < 5; i += 1) await call(admin);
      const rows = await c.query(`SELECT 1 FROM refunds WHERE order_id = $1`, [
        fixture.orderId,
      ]);
      assert.equal(rows.rowCount, 1);
    });
  },
);

test(
  "ítem de otro pedido: corta antes de Pagos (el puerto no se llama)",
  { skip: gated },
  async () => {
    const pool = await testPool();
    await withTestTransaction(pool, async (c) => {
      const fixture = await seedFixture(c, { registered: true, lineTotals: ["10.00"] });
      const other = await seedFixture(c, { registered: true, lineTotals: ["5.00"] });
      const spy = spyPort();
      await assert.rejects(
        requestRefund(c, {
          conversationId: fixture.conversationId,
          orderItemId: other.itemIds[0],
          viewer: viewerFor(fixture),
          port: spy.port,
        }),
        rejectsWith("REFUND_ITEM_NOT_IN_ORDER"),
      );
      assert.equal(spy.calls(), 0);
    });
  },
);

test(
  "puerto que rechaza ⇒ BusinessError con el código del puerto y 0 filas",
  { skip: gated },
  async () => {
    const pool = await testPool();
    await withTestTransaction(pool, async (c) => {
      const fixture = await seedFixture(c, { registered: true, lineTotals: ["10.00"] });
      const rejecting: PaymentRefundPort = {
        requestRefund: async () => ({
          kind: "rejected",
          code: "REFUND_ORDER_NOT_RELEASED",
        }),
      };
      await assert.rejects(
        requestRefund(c, {
          conversationId: fixture.conversationId,
          orderItemId: fixture.itemIds[0],
          viewer: viewerFor(fixture),
          port: rejecting,
        }),
        rejectsWith("REFUND_ORDER_NOT_RELEASED"),
      );
      const rows = await c.query(`SELECT 1 FROM refunds WHERE order_id = $1`, [
        fixture.orderId,
      ]);
      assert.equal(rows.rowCount, 0);
    });
  },
);

test(
  "guestWhatsapp: null explícito, valor no-string y espacios alrededor",
  { skip: gated },
  async () => {
    const pool = await testPool();
    await withTestTransaction(pool, async (c) => {
      const fixture = await seedFixture(c, {
        registered: false,
        lineTotals: ["10.00", "20.00"],
      });
      const viewer = viewerFor(fixture);

      const withNull = await requestRefund(c, {
        conversationId: fixture.conversationId,
        orderItemId: fixture.itemIds[0],
        viewer,
        port: chatPort(c),
        guestWhatsapp: null,
      });
      const nullRow = await c.query<{ guest_whatsapp: string | null }>(
        `SELECT guest_whatsapp FROM refunds WHERE id = $1`,
        [withNull.refundId],
      );
      assert.equal(nullRow.rows[0].guest_whatsapp, null);

      await assert.rejects(
        requestRefund(c, {
          conversationId: fixture.conversationId,
          orderItemId: fixture.itemIds[1],
          viewer,
          port: chatPort(c),
          guestWhatsapp: 59171234567,
        }),
        rejectsWith("VALIDATION_FAILED"),
      );

      const padded = await requestRefund(c, {
        conversationId: fixture.conversationId,
        orderItemId: fixture.itemIds[1],
        viewer,
        port: chatPort(c),
        guestWhatsapp: "  +59171234567  ",
      });
      const paddedRow = await c.query<{ guest_whatsapp: string | null }>(
        `SELECT guest_whatsapp FROM refunds WHERE id = $1`,
        [padded.refundId],
      );
      assert.equal(paddedRow.rows[0].guest_whatsapp, "+59171234567");
    });
  },
);

test(
  "ítem no entregado: no escribe el audit de revisión del admin",
  { skip: gated },
  async () => {
    const pool = await testPool();
    await withTestTransaction(pool, async (c) => {
      const fixture = await seedFixture(c, { registered: true, lineTotals: ["10.00"] });
      const view = await requestRefund(c, {
        conversationId: fixture.conversationId,
        orderItemId: fixture.itemIds[0],
        viewer: viewerFor(fixture),
        port: chatPort(c),
      });
      const audit = await c.query(
        `SELECT 1 FROM audit_log
         WHERE action = 'chat.refund.admin_required' AND entity_id = $1`,
        [view.refundId],
      );
      assert.equal(audit.rowCount, 0);
    });
  },
);


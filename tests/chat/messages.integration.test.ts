/**
 * F7 — chat real admin↔cliente: mensajes, autorización por objeto, cursor,
 * rate limit, auditoría admin, inicio admin desde pedido y entrega manual
 * reflejada en el hilo.
 */
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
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
  CHAT_MESSAGE_LIMIT,
  listMessagesForConversation,
  sendMessage,
  startAdminConversation,
} from "../../src/features/chat/application/messages.ts";
import {
  decodeMessageCursor,
  encodeMessageCursor,
} from "../../src/features/chat/domain/message-cursor.ts";
import { normalizeMessageBody } from "../../src/features/chat/domain/message-policy.ts";
import { deliverManual } from "../../src/features/entrega/application/deliver-manual.ts";

const KEY = randomBytes(32);
const KEYRING = Buffer.concat([Buffer.from([1]), Buffer.from([1]), KEY]).toString("base64");
process.env.PLAYNEX_DATA_KEYRING = KEYRING;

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

function isCode(code: string) {
  return (error: unknown) => error instanceof BusinessError && error.code === code;
}

async function seedUser(
  c: PoolClient,
  role: "customer" | "admin" = "customer",
): Promise<string> {
  const id = randomUUID();
  await c.query(
    `INSERT INTO users (id, email, password_hash, role) VALUES ($1, $2, 'x', $3)`,
    [id, `chat-msg-${id}@test.local`, role],
  );
  return id;
}

async function seedGuestOrder(c: PoolClient): Promise<{ orderId: string; token: string }> {
  const id = randomUUID();
  const token = generateOpaqueToken();
  await c.query(
    `INSERT INTO orders
       (id, guest_email, buyer_type, access_token_hash, status, price_audience, fx_rate_to_bob, subtotal, total, paid_at)
     VALUES ($1, $2, 'guest', $3, 'paid', 'client', 1, 10, 10, now())`,
    [id, `guest-${id}@test.local`, token.hash],
  );
  return { orderId: id, token: token.plaintext };
}

async function seedUserOrder(c: PoolClient, userId: string): Promise<string> {
  const id = randomUUID();
  await c.query(
    `INSERT INTO orders
       (id, user_id, buyer_type, access_token_hash, status, price_audience, fx_rate_to_bob, subtotal, total, paid_at)
     VALUES ($1, $2, 'customer', $3, 'paid', 'client', 1, 10, 10, now())`,
    [id, userId, generateOpaqueToken().hash],
  );
  return id;
}

async function seedConversation(
  c: PoolClient,
  input: {
    userId?: string | null;
    guestEmail?: string | null;
    orderId?: string | null;
    orderItemId?: string | null;
    topic?: "general" | "order_issue" | "manual_request";
    status?: "open" | "closed";
    tokenHash?: Buffer | null;
  },
): Promise<string> {
  const res = await c.query<{ id: string }>(
    `INSERT INTO conversations
       (user_id, guest_email, order_id, order_item_id, topic, status, access_token_hash)
     VALUES ($1, $2, $3, $4, $5, $6, $7)
     RETURNING id`,
    [
      input.userId ?? null,
      input.guestEmail ?? null,
      input.orderId ?? null,
      input.orderItemId ?? null,
      input.topic ?? "general",
      input.status ?? "open",
      input.tokenHash ?? null,
    ],
  );
  return res.rows[0].id;
}

async function insertRawMessage(
  c: PoolClient,
  conversationId: string,
  input: {
    senderType: "customer" | "admin" | "system";
    senderUserId?: string | null;
    body: string;
    createdAt: string;
  },
): Promise<string> {
  const res = await c.query<{ id: string }>(
    `INSERT INTO messages (conversation_id, sender_type, sender_user_id, kind, body, created_at)
     VALUES ($1, $2, $3, 'text', $4, $5)
     RETURNING id::text AS id`,
    [conversationId, input.senderType, input.senderUserId ?? null, input.body, input.createdAt],
  );
  return res.rows[0].id;
}

test("message-policy y cursor: validación, NFC, límites y cursor opaco", () => {
  assert.deepEqual(normalizeMessageBody("  hola\r\nmundo  "), {
    ok: true,
    body: "hola\nmundo",
  });
  assert.equal(normalizeMessageBody("").ok, false);
  assert.equal(normalizeMessageBody("   ").ok, false);
  assert.equal(normalizeMessageBody("x".repeat(4001)).ok, false);
  assert.equal(normalizeMessageBody("<script>alert(1)</script>").ok, false);
  assert.equal(normalizeMessageBody("a\u0000b").ok, false);
  assert.equal(normalizeMessageBody("x".repeat(4000)).ok, true);

  const cursor = encodeMessageCursor({
    createdAt: "2026-01-02T03:04:05.000Z",
    id: "42",
  });
  assert.deepEqual(decodeMessageCursor(cursor), {
    createdAt: "2026-01-02T03:04:05.000Z",
    id: "42",
  });
  assert.equal(decodeMessageCursor("basura"), null);
  assert.equal(decodeMessageCursor("2026-01-02T03:04:05.000Z|abc"), null);
});

test("chat: dueño y admin envían/leen; DTO allowlist; ajenos rechazados", { skip: !hasDb }, async () => {
  const p = await pool();
  await withTestTransaction(p, async (c) => {
    const owner = await seedUser(c);
    const other = await seedUser(c);
    const admin = await seedUser(c, "admin");
    const convId = await seedConversation(c, { userId: owner });
    const ownerViewer = { kind: "user" as const, userId: owner, role: "customer" as const };
    const adminViewer = { kind: "user" as const, userId: admin, role: "admin" as const };

    const sent = await sendMessage(c, {
      conversationId: convId,
      viewer: ownerViewer,
      body: "Hola soporte",
    });
    assert.equal(sent.senderType, "customer");
    assert.equal(sent.body, "Hola soporte");
    assert.equal("senderUserId" in sent, false);

    const adminSent = await sendMessage(c, {
      conversationId: convId,
      viewer: adminViewer,
      body: "Te ayudamos",
    });
    assert.equal(adminSent.senderType, "admin");

    const page = await listMessagesForConversation(c, {
      conversationId: convId,
      viewer: ownerViewer,
      limit: 10,
    });
    assert.deepEqual(
      page.items.map((m) => m.body),
      ["Hola soporte", "Te ayudamos"],
    );
    assert.equal(JSON.stringify(page).includes(admin), false, "sin sender_user_id");

    // Admin de otro usuario y usuario ajeno no participan.
    await assert.rejects(
      () => sendMessage(c, { conversationId: convId, viewer: { kind: "user", userId: other, role: "customer" }, body: "intruso" }),
      isCode("CHAT_NOT_PARTICIPANT"),
    );
    await assert.rejects(
      () => listMessagesForConversation(c, { conversationId: convId, viewer: { kind: "user", userId: other, role: "customer" } }),
      isCode("CHAT_NOT_PARTICIPANT"),
    );
    await assert.rejects(
      () => sendMessage(c, { conversationId: convId, viewer: { kind: "none" }, body: "x" }),
      isCode("CHAT_NOT_PARTICIPANT"),
    );

    // Auditoría admin sin contenido.
    const audit = await c.query<{ after: unknown }>(
      `SELECT after FROM audit_log WHERE action = 'chat.message_sent' AND entity_id = $1`,
      [convId],
    );
    assert.equal(audit.rows.length, 1);
    assert.equal(JSON.stringify(audit.rows[0].after).includes("Te ayudamos"), false);
  });
});

test("chat invitado: token de conversación y de pedido; pedido ajeno denegado", { skip: !hasDb }, async () => {
  const p = await pool();
  await withTestTransaction(p, async (c) => {
    const order = await seedGuestOrder(c);
    const foreign = await seedGuestOrder(c);
    const guestConvToken = generateOpaqueToken();
    const convId = await seedConversation(c, {
      guestEmail: `guest-${order.orderId}@test.local`,
      orderId: order.orderId,
      topic: "order_issue",
      tokenHash: guestConvToken.hash,
    });

    const byConv = await sendMessage(c, {
      conversationId: convId,
      viewer: { kind: "guest", token: guestConvToken.plaintext },
      body: "desde token conversación",
    });
    assert.equal(byConv.senderType, "customer");

    const byOrder = await sendMessage(c, {
      conversationId: convId,
      viewer: { kind: "guest", token: order.token },
      body: "desde token pedido",
    });
    assert.equal(byOrder.body, "desde token pedido");

    const page = await listMessagesForConversation(c, {
      conversationId: convId,
      viewer: { kind: "guest", token: order.token },
    });
    assert.equal(page.items.length, 2);

    await assert.rejects(
      () => listMessagesForConversation(c, {
        conversationId: convId,
        viewer: { kind: "guest", token: foreign.token },
      }),
      isCode("CHAT_NOT_PARTICIPANT"),
    );
    await assert.rejects(
      () => sendMessage(c, {
        conversationId: convId,
        viewer: { kind: "guest", token: foreign.token },
        body: "ajeno",
      }),
      isCode("CHAT_NOT_PARTICIPANT"),
    );
  });
});

test("chat: cerrada es solo lectura, body inválido y rate limit de envío", { skip: !hasDb }, async () => {
  const p = await pool();
  await withTestTransaction(p, async (c) => {
    const owner = await seedUser(c);
    const viewer = { kind: "user" as const, userId: owner, role: "customer" as const };
    const closedId = await seedConversation(c, { userId: owner, status: "closed" });
    await assert.rejects(
      () => sendMessage(c, { conversationId: closedId, viewer, body: "hola" }),
      isCode("CHAT_CONVERSATION_CLOSED"),
    );
    const emptyPage = await listMessagesForConversation(c, { conversationId: closedId, viewer });
    assert.equal(emptyPage.items.length, 0);

    const convId = await seedConversation(c, { userId: owner });
    for (const invalid of ["", "   ", "<b>x</b>", "x".repeat(4001), "a\u0000b"]) {
      await assert.rejects(
        () => sendMessage(c, { conversationId: convId, viewer, body: invalid }),
        isCode("VALIDATION_FAILED"),
      );
    }
    for (let i = 0; i < CHAT_MESSAGE_LIMIT; i += 1) {
      await sendMessage(c, { conversationId: convId, viewer, body: `msg ${i}` });
    }
    await assert.rejects(
      () => sendMessage(c, { conversationId: convId, viewer, body: "fuera de límite" }),
      isCode("CHAT_RATE_LIMITED"),
    );
  });
});

test("cursor (created_at, id): página inicial, anteriores, nuevos y empate de timestamp", { skip: !hasDb }, async () => {
  const p = await pool();
  await withTestTransaction(p, async (c) => {
    const owner = await seedUser(c);
    const viewer = { kind: "user" as const, userId: owner, role: "customer" as const };
    const convId = await seedConversation(c, { userId: owner });
    const tie = "2026-01-01T10:00:00.000Z";
    const ids: string[] = [];
    for (let i = 0; i < 5; i += 1) {
      ids.push(
        await insertRawMessage(c, convId, {
          senderType: "customer",
          senderUserId: owner,
          body: `m${i}`,
          createdAt: i < 2 ? tie : `2026-01-01T10:00:0${i}.000Z`,
        }),
      );
    }

    const first = await listMessagesForConversation(c, {
      conversationId: convId,
      viewer,
      limit: 2,
    });
    assert.equal(first.items.length, 2);
    assert.deepEqual(first.items.map((m) => m.body), ["m3", "m4"]);
    assert.ok(first.nextCursor);
    assert.equal(first.hasMore, true);

    const second = await listMessagesForConversation(c, {
      conversationId: convId,
      viewer,
      limit: 2,
      before: first.nextCursor,
    });
    assert.deepEqual(second.items.map((m) => m.body), ["m1", "m2"]);
    assert.ok(second.nextCursor);

    const third = await listMessagesForConversation(c, {
      conversationId: convId,
      viewer,
      limit: 2,
      before: second.nextCursor,
    });
    assert.deepEqual(third.items.map((m) => m.body), ["m0"]);
    assert.equal(third.hasMore, false);
    assert.equal(third.nextCursor, null);
    assert.equal(new Set([...first.items, ...second.items, ...third.items].map((m) => m.id)).size, 5);

    // Empate de created_at: desempata id y no repite.
    const extra = await insertRawMessage(c, convId, {
      senderType: "customer",
      senderUserId: owner,
      body: "nuevo",
      createdAt: "2026-01-01T10:00:09.000Z",
    });
    const after = await listMessagesForConversation(c, {
      conversationId: convId,
      viewer,
      after: encodeMessageCursor({ createdAt: tie, id: ids[1] }),
      limit: 2,
    });
    assert.deepEqual(after.items.map((m) => m.body), ["m2", "m3"]);
    assert.equal(after.hasMore, true);
    const after2 = await listMessagesForConversation(c, {
      conversationId: convId,
      viewer,
      after: after.nextCursor ?? "",
      limit: 10,
    });
    assert.deepEqual(after2.items.map((m) => m.body), ["m4", "nuevo"]);
    assert.equal(after2.items.at(-1)?.id, extra);

    await assert.rejects(
      () => listMessagesForConversation(c, { conversationId: convId, viewer, before: "malo" }),
      isCode("VALIDATION_FAILED"),
    );
  });
});

test("startAdminConversation: solo admin, crea/retiene hilo del pedido y audita sin contenido", { skip: !hasDb }, async () => {
  const p = await pool();
  await withTestTransaction(p, async (c) => {
    const owner = await seedUser(c);
    const admin = await seedUser(c, "admin");
    const adminViewer = { kind: "user" as const, userId: admin, role: "admin" as const };
    const customerViewer = { kind: "user" as const, userId: owner, role: "customer" as const };
    const { orderId } = await seedGuestOrder(c);

    await assert.rejects(
      () => startAdminConversation(c, { viewer: customerViewer, orderId, message: "hola" }),
      isCode("CHAT_NOT_PARTICIPANT"),
    );

    const first = await startAdminConversation(c, {
      viewer: adminViewer,
      orderId,
      message: "Escribinos por acá",
    });
    assert.equal(first.reused, false);
    assert.ok(first.conversationId);
    const second = await startAdminConversation(c, {
      viewer: adminViewer,
      orderId,
      message: "Seguimos por acá",
    });
    assert.equal(second.reused, true);
    assert.equal(second.conversationId, first.conversationId);

    const rows = await c.query<{ order_id: string | null; guest_email: string | null; user_id: string | null }>(
      `SELECT order_id, guest_email::text AS guest_email, user_id FROM conversations WHERE id = $1`,
      [first.conversationId],
    );
    assert.equal(rows.rows[0].order_id, orderId);
    assert.equal(rows.rows[0].guest_email !== null, true);

    const thread = await listMessagesForConversation(c, {
      conversationId: first.conversationId,
      viewer: adminViewer,
      limit: 10,
    });
    assert.deepEqual(thread.items.map((m) => m.body), ["Escribinos por acá", "Seguimos por acá"]);

    const audit = await c.query<{ after: unknown }>(
      `SELECT after FROM audit_log WHERE action = 'chat.admin_conversation_started' AND entity_id = $1`,
      [first.conversationId],
    );
    assert.ok(audit.rows.length >= 1);
    for (const row of audit.rows) {
      assert.equal(JSON.stringify(row.after).includes("Escribinos"), false);
    }

    // Usuario dueño del pedido registrado puede leer el hilo iniciado por admin.
    const userOrder = await seedUserOrder(c, owner);
    const started = await startAdminConversation(c, {
      viewer: adminViewer,
      orderId: userOrder,
      message: "Hola cliente",
    });
    const customerPage = await listMessagesForConversation(c, {
      conversationId: started.conversationId,
      viewer: customerViewer,
    });
    assert.equal(customerPage.items[0]?.body, "Hola cliente");
  });
});

test("entrega manual: publica el contenido como mensaje system en la conversación y mantiene la entrega", { skip: !hasDb }, async () => {
  const p = await pool();
  await withTestTransaction(p, async (c) => {
    const owner = await seedUser(c);
    const admin = await seedUser(c, "admin");
    const orderId = await seedUserOrder(c, owner);
    const productId = randomUUID();
    await c.query(
      `INSERT INTO products (id, title, slug, status) VALUES ($1, $2, $3, 'active')`,
      [productId, `P ${productId}`, `p-${productId}`],
    );
    const variantId = randomUUID();
    await c.query(
      `INSERT INTO product_variants
         (id, product_id, name, fulfillment_type, price_mode, list_price, is_enabled)
       VALUES ($1, $2, 'v', 'manual_chat', 'fixed', 10, true)`,
      [variantId, productId],
    );
    const itemId = randomUUID();
    await c.query(
      `INSERT INTO order_items
         (id, order_id, variant_id, product_title, variant_name, fulfillment_type,
          quantity, list_price, unit_price, line_total, fulfillment_status)
       VALUES ($1, $2, $3, 'Producto Manual', 'Variante', 'manual_chat', 1, 10, 10, 10, 'awaiting_manual')`,
      [itemId, orderId, variantId],
    );

    const out = await deliverManual(c, {
      itemId,
      actorUserId: admin,
      fields: [
        { label: "Usuario", value: "cuenta@test.local" },
        { label: "Clave", value: "secreto-entrega" },
      ],
      ip: "203.0.113.10",
    });
    assert.ok(out.deliveryId);

    const conv = await c.query<{ id: string; status: string; order_item_id: string | null; order_id: string | null }>(
      `SELECT id, status, order_item_id, order_id FROM conversations WHERE order_id = $1 AND topic = 'manual_request'`,
      [orderId],
    );
    assert.equal(conv.rows.length, 1);
    assert.equal(conv.rows[0].status, "closed");
    assert.equal(conv.rows[0].order_item_id, null);

    const messages = await c.query<{
      sender_type: string;
      sender_user_id: string | null;
      body: string;
      kind: string;
      order_item_id: string | null;
      delivery_fields: unknown;
    }>(
      `SELECT sender_type, sender_user_id, body, kind, order_item_id, delivery_fields
       FROM messages WHERE conversation_id = $1 ORDER BY id ASC`,
      [conv.rows[0].id],
    );
    assert.equal(messages.rows.length, 1);
    assert.equal(messages.rows[0].sender_type, "admin");
    assert.equal(messages.rows[0].sender_user_id, admin);
    assert.equal(messages.rows[0].kind, "delivery");
    assert.equal(messages.rows[0].order_item_id, itemId);
    assert.deepEqual(messages.rows[0].delivery_fields, {
      kind: "fields",
      fields: [
        { label: "Usuario", value: "cuenta@test.local" },
        { label: "Clave", value: "secreto-entrega" },
      ],
    });
    assert.match(messages.rows[0].body, /Usuario: cuenta@test\.local/);
    assert.match(messages.rows[0].body, /Clave: secreto-entrega/);
    assert.equal(messages.rows[0].body.startsWith("Entrega manual entregada:"), false);
    const systemRows = await c.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM messages WHERE conversation_id = $1 AND sender_type = 'system'`,
      [conv.rows[0].id],
    );
    assert.equal(systemRows.rows[0].n, 0);

    // La fuente de verdad sigue siendo deliveries.content_enc.
    const delivery = await c.query<{ content_enc: Buffer | null }>(
      `SELECT content_enc FROM deliveries WHERE id = $1`,
      [out.deliveryId],
    );
    assert.ok(delivery.rows[0].content_enc);
  });
});

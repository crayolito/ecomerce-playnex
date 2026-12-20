/**
 * U9 — integración de solicitudes en `playnex_test` (gated).
 * Autorización, idempotencia de `general`, token de invitado, nota, cierre y
 * garantía de que `messages` no recibe filas.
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
import { createRequest } from "../../src/features/chat/application/create-request.ts";
import { listAdminRequests } from "../../src/features/chat/application/list-requests.ts";
import { closeRequest } from "../../src/features/chat/application/close-request.ts";
import { getRequest, listRequests } from "../../src/features/chat/application/list-requests.ts";
import { closeOnResolve } from "../../src/features/chat/application/close-on-resolve.ts";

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

async function seedUser(c: PoolClient, role: "customer" | "admin" = "customer"): Promise<string> {
  const id = randomUUID();
  await c.query(
    `INSERT INTO users (id, email, password_hash, role) VALUES ($1, $2, 'x', $3)`,
    [id, `chat-${id}@test.local`, role],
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

async function seedManualItem(c: PoolClient, orderId: string): Promise<string> {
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
     VALUES ($1, $2, $3, 'Producto', 'Variante', 'manual_chat', 1, 10, 10, 10, 'awaiting_manual')`,
    [itemId, orderId, variantId],
  );
  return itemId;
}

function isCode(code: string) {
  return (error: unknown) => error instanceof BusinessError && error.code === code;
}

test("general: idempotente por usuario y sin filas en messages", { skip: !hasDb }, async () => {
  const p = await pool();
  await withTestTransaction(p, async (c) => {
    const user = await seedUser(c);
    const viewer = { kind: "user" as const, userId: user, role: "customer" as const };

    const first = await createRequest(c, { topic: "general", note: "ayuda", viewer });
    const second = await createRequest(c, { topic: "general", note: "otra", viewer });
    assert.equal(first.request.id, second.request.id);
    assert.equal(first.request.note, "ayuda");
    assert.equal(second.accessToken, null);

    const list = await listRequests(c, { viewer });
    assert.equal(list.length, 1);

    const messages = await c.query<{ n: number }>(`SELECT count(*)::int AS n FROM messages`);
    assert.equal(messages.rows[0].n, 0);
  });
});

test("general sin sesión ⇒ 401; guest no puede crear general", { skip: !hasDb }, async () => {
  const p = await pool();
  await withTestTransaction(p, async (c) => {
    await assert.rejects(
      createRequest(c, { topic: "general", viewer: { kind: "none" } }),
      isCode("CHAT_GENERAL_REQUIRES_SESSION"),
    );
    const { token } = await seedGuestOrder(c);
    assert.ok(token);
    await assert.rejects(
      createRequest(c, { topic: "general", viewer: { kind: "guest", orderToken: token } }),
      isCode("CHAT_GENERAL_REQUIRES_SESSION"),
    );
  });
});

test("invitado: crea manual_request con token de pedido y accede con token de solicitud", { skip: !hasDb }, async () => {
  const p = await pool();
  await withTestTransaction(p, async (c) => {
    const { orderId, token } = await seedGuestOrder(c);
    const itemId = await seedManualItem(c, orderId);

    const created = await createRequest(c, {
      topic: "manual_request",
      orderItemId: itemId,
      note: "mi pedido",
      viewer: { kind: "guest", orderToken: token },
    });
    assert.ok(created.accessToken);
    assert.equal(created.request.topic, "manual_request");

    const fetched = await getRequest(c, {
      conversationId: created.request.id,
      viewer: { kind: "guest", token: created.accessToken },
    });
    assert.equal(fetched.id, created.request.id);
    assert.equal(JSON.stringify(fetched).includes("guest-"), false);

    // IDOR: otro token de invitado no puede leer ni cerrar.
    const foreign = generateOpaqueToken().plaintext;
    await assert.rejects(
      getRequest(c, {
        conversationId: created.request.id,
        viewer: { kind: "guest", token: foreign },
      }),
      isCode("CHAT_NOT_PARTICIPANT"),
    );
    await assert.rejects(
      closeRequest(c, {
        conversationId: created.request.id,
        viewer: { kind: "guest", token: foreign },
      }),
      isCode("CHAT_NOT_PARTICIPANT"),
    );

    // IDOR de usuario ajeno con sesión.
    const otherUser = await seedUser(c);
    await assert.rejects(
      getRequest(c, {
        conversationId: created.request.id,
        viewer: { kind: "user", userId: otherUser, role: "customer" },
      }),
      isCode("CHAT_NOT_PARTICIPANT"),
    );
  });
});

test("token de pedido inválido ⇒ CHAT_ORDER_ACCESS_DENIED; pedido de usuario no acepta invitado", { skip: !hasDb }, async () => {
  const p = await pool();
  await withTestTransaction(p, async (c) => {
    await assert.rejects(
      createRequest(c, {
        topic: "order_issue",
        viewer: { kind: "guest", orderToken: "no-existe" },
      }),
      isCode("CHAT_ORDER_ACCESS_DENIED"),
    );

    const user = await seedUser(c);
    const orderId = randomUUID();
    const orderToken = generateOpaqueToken();
    await c.query(
      `INSERT INTO orders
         (id, user_id, buyer_type, access_token_hash, status, price_audience, fx_rate_to_bob, subtotal, total, paid_at)
       VALUES ($1, $2, 'customer', $3, 'paid', 'client', 1, 10, 10, now())`,
      [orderId, user, orderToken.hash],
    );
    await assert.rejects(
      createRequest(c, {
        topic: "order_issue",
        viewer: { kind: "guest", orderToken: orderToken.plaintext },
      }),
      isCode("CHAT_ORDER_ACCESS_DENIED"),
    );
  });
});

test("nota y tema: inválidos ⇒ 422; manual sobre ítem no awaiting_manual ⇒ 422", { skip: !hasDb }, async () => {
  const p = await pool();
  await withTestTransaction(p, async (c) => {
    const user = await seedUser(c);
    const viewer = { kind: "user" as const, userId: user, role: "customer" as const };
    await assert.rejects(
      createRequest(c, { topic: "general", note: "<script>", viewer }),
      isCode("CHAT_NOTE_INVALID"),
    );
    await assert.rejects(
      createRequest(c, { topic: "general", note: "x".repeat(281), viewer }),
      isCode("CHAT_NOTE_INVALID"),
    );
    await assert.rejects(
      createRequest(c, { topic: "manual_request", viewer }),
      isCode("CHAT_TOPIC_INVALID"),
    );
  });
});

test("usuario registrado: crea manual_request propio, reutiliza hilo abierto y rechaza ajeno", { skip: !hasDb }, async () => {
  const p = await pool();
  await withTestTransaction(p, async (c) => {
    const owner = await seedUser(c);
    const other = await seedUser(c);
    const orderId = randomUUID();
    await c.query(
      `INSERT INTO orders
         (id, user_id, buyer_type, status, price_audience, fx_rate_to_bob, subtotal, total, paid_at)
       VALUES ($1, $2, 'customer', 'paid', 'client', 1, 10, 10, now())`,
      [orderId, owner],
    );
    const itemId = await seedManualItem(c, orderId);
    const viewer = { kind: "user" as const, userId: owner, role: "customer" as const };

    const first = await createRequest(c, {
      topic: "manual_request",
      orderItemId: itemId,
      note: "quiero mi entrega",
      viewer,
    });
    assert.equal(first.request.topic, "manual_request");
    assert.equal(first.accessToken, null);

    // Reutiliza el hilo abierto existente del mismo ítem (idempotente).
    const second = await createRequest(c, {
      topic: "manual_request",
      orderItemId: itemId,
      viewer,
    });
    assert.equal(second.request.id, first.request.id);
    assert.equal(second.accessToken, null);

    const foreignViewer = { kind: "user" as const, userId: other, role: "customer" as const };
    // Ítem de otro usuario: mismo error que pedido ajeno (no filtra existencia).
    await assert.rejects(
      createRequest(c, { topic: "manual_request", orderItemId: itemId, viewer: foreignViewer }),
      isCode("CHAT_ORDER_ACCESS_DENIED"),
    );
    // Pedido ajeno en order_issue.
    await assert.rejects(
      createRequest(c, { topic: "order_issue", orderId, viewer: foreignViewer }),
      isCode("CHAT_ORDER_ACCESS_DENIED"),
    );
  });
});

test("orden ajena ⇒ CHAT_ORDER_ACCESS_DENIED (no filtra existencia)", { skip: !hasDb }, async () => {
  const p = await pool();
  await withTestTransaction(p, async (c) => {
    const owner = await seedUser(c);
    const other = await seedUser(c);
    const orderId = randomUUID();
    await c.query(
      `INSERT INTO orders (id, user_id, buyer_type, status, price_audience, fx_rate_to_bob, subtotal, total, paid_at)
       VALUES ($1, $2, 'customer', 'paid', 'client', 1, 10, 10, now())`,
      [orderId, owner],
    );
    await assert.rejects(
      createRequest(c, {
        topic: "order_issue",
        orderId,
        viewer: { kind: "user", userId: other, role: "customer" },
      }),
      isCode("CHAT_ORDER_ACCESS_DENIED"),
    );
  });
});

test("cierre: idempotente y por resolución de la entrega manual", { skip: !hasDb }, async () => {
  const p = await pool();
  await withTestTransaction(p, async (c) => {
    const { orderId, token } = await seedGuestOrder(c);
    const itemId = await seedManualItem(c, orderId);
    const created = await createRequest(c, {
      topic: "manual_request",
      orderItemId: itemId,
      viewer: { kind: "guest", orderToken: token },
    });

    const closed = await closeRequest(c, {
      conversationId: created.request.id,
      viewer: { kind: "guest", token: created.accessToken },
    });
    assert.equal(closed.status, "closed");
    const again = await closeRequest(c, {
      conversationId: created.request.id,
      viewer: { kind: "guest", token: created.accessToken },
    });
    assert.equal(again.status, "closed");

    // AC-C17: el invitado cierra con tipo `customer` y sin uuid (no es un usuario).
    const guestRow = await c.query<{ closed_by: string | null; closed_by_type: string | null }>(
      `SELECT closed_by, closed_by_type FROM conversations WHERE id = $1`,
      [created.request.id],
    );
    assert.equal(guestRow.rows[0].closed_by, null);
    assert.equal(guestRow.rows[0].closed_by_type, "customer");
    // Y el audit no se duplica al repetir el cierre.
    const audits = await c.query<{ count: string }>(
      `SELECT count(*)::text AS count FROM audit_log
        WHERE action = 'chat.conversation_closed' AND entity_id = $1`,
      [created.request.id],
    );
    assert.equal(audits.rows[0].count, "1");

    const secondOrder = await seedGuestOrder(c);
    const secondItem = await seedManualItem(c, secondOrder.orderId);
    const second = await createRequest(c, {
      topic: "manual_request",
      orderItemId: secondItem,
      viewer: { kind: "guest", orderToken: secondOrder.token },
    });
    const resolved = await closeOnResolve(c, { orderItemId: secondItem });
    assert.equal(resolved, 1);
    const row = await c.query<{ status: string; closed_at: Date | null; closed_by_type: string | null }>(
      `SELECT status, closed_at, closed_by_type FROM conversations WHERE id = $1`,
      [second.request.id],
    );
    assert.equal(row.rows[0].status, "closed");
    assert.ok(row.rows[0].closed_at);
    // AC-C17/AC-C8: la resolución cierra como `system` y deja su audit.
    assert.equal(row.rows[0].closed_by_type, "system");
    const systemAudit = await c.query<{ count: string }>(
      `SELECT count(*)::text AS count FROM audit_log
        WHERE action = 'chat.conversation_closed' AND entity_id = $1
          AND after->>'via' = 'system'`,
      [second.request.id],
    );
    assert.equal(systemAudit.rows[0].count, "1");
    // Repetir la resolución no reescribe ni re-audita (ya no está `open`).
    assert.equal(await closeOnResolve(c, { orderItemId: secondItem }), 0);
  });
});

test("cierre por cliente y por admin: closed_by con uuid y tipo correcto", { skip: !hasDb }, async () => {
  const p = await pool();
  await withTestTransaction(p, async (c) => {
    const user = await seedUser(c);
    const admin = await seedUser(c, "admin");
    const own = await createRequest(c, {
      topic: "general",
      viewer: { kind: "user", userId: user, role: "customer" },
    });
    await closeRequest(c, {
      conversationId: own.request.id,
      viewer: { kind: "user", userId: user, role: "customer" },
    });
    const ownRow = await c.query<{ closed_by: string | null; closed_by_type: string | null }>(
      `SELECT closed_by, closed_by_type FROM conversations WHERE id = $1`,
      [own.request.id],
    );
    assert.equal(ownRow.rows[0].closed_by, user);
    assert.equal(ownRow.rows[0].closed_by_type, "customer");

    const other = await createRequest(c, {
      topic: "general",
      viewer: { kind: "user", userId: user, role: "customer" },
    });
    await closeRequest(c, {
      conversationId: other.request.id,
      viewer: { kind: "user", userId: admin, role: "admin" },
    });
    const adminRow = await c.query<{ closed_by: string | null; closed_by_type: string | null }>(
      `SELECT closed_by, closed_by_type FROM conversations WHERE id = $1`,
      [other.request.id],
    );
    assert.equal(adminRow.rows[0].closed_by, admin);
    assert.equal(adminRow.rows[0].closed_by_type, "admin");

    // La bandeja admin muestra quién cerró (email del actor, sin ids internos).
    const inbox = await listAdminRequests(c, {
      viewer: { kind: "user", userId: admin, role: "admin" },
      limit: 50,
      offset: 0,
    });
    const row = inbox.find((request) => request.id === other.request.id);
    assert.equal(row?.closedByType, "admin");
    assert.equal(row?.closedByEmail?.endsWith("@test.local"), true);
    const ownRowDto = inbox.find((request) => request.id === own.request.id);
    assert.equal(ownRowDto?.closedByType, "customer");
    // El cliente es un usuario: hay email del actor. El invitado cierra con
    // `closed_by = NULL` (el test de cierre lo verifica en la DB).
    assert.equal(ownRowDto?.closedByEmail?.endsWith("@test.local"), true);
  });
});

test("rate limit de cierre: 30/min por actor y solicitud ⇒ 429 tipado", { skip: !hasDb }, async () => {  const p = await pool();
  await withTestTransaction(p, async (c) => {
    const user = await seedUser(c);
    const viewer = { kind: "user" as const, userId: user, role: "customer" as const };
    const created = await createRequest(c, { topic: "general", viewer });

    for (let i = 0; i < 30; i += 1) {
      await closeRequest(c, { conversationId: created.request.id, viewer });
    }
    await assert.rejects(
      closeRequest(c, { conversationId: created.request.id, viewer }),
      (error: unknown) =>
        error instanceof BusinessError && error.code === "CHAT_RATE_LIMITED",
    );
  });
});

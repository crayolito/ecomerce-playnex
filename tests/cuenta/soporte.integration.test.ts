/**
 * U11 — `/cuenta/soporte-garantias` (AC-P8): la lista consume el lector público
 * de Entrega-Chat (`listRequests`), nunca una query propia: sólo solicitudes del
 * usuario de la sesión, con la allowlist del DTO de cliente.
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
import { listRequests } from "../../src/features/chat/application/list-requests.ts";
import { BusinessError } from "../../src/lib/errors/problem.ts";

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

async function insertUser(c: PoolClient): Promise<string> {
  const res = await c.query<{ id: string }>(
    `INSERT INTO users (email, password_hash, full_name, role)
     VALUES ($1, 'fixture-hash', 'Fixture Soporte', 'customer')
     RETURNING id`,
    [`soporte-${randomUUID()}@test.local`],
  );
  return res.rows[0].id;
}

async function insertConversation(
  c: PoolClient,
  input: {
    userId: string | null;
    guestEmail?: string | null;
    topic?: "manual_request" | "order_issue" | "general";
    status?: "open" | "closed";
    accessTokenHash?: Buffer | null;
    createdAt?: Date;
    orderId?: string | null;
  },
): Promise<string> {
  const res = await c.query<{ id: string }>(
    `INSERT INTO conversations (user_id, guest_email, topic, status, access_token_hash, created_at, order_id)
     VALUES ($1, $2, $3, $4, $5, $6, $7)
     RETURNING id`,
    [
      input.userId,
      input.guestEmail ?? null,
      input.topic ?? "general",
      input.status ?? "open",
      input.accessTokenHash ?? null,
      (input.createdAt ?? new Date()).toISOString(),
      input.orderId ?? null,
    ],
  );
  return res.rows[0].id;
}

async function insertOrder(c: PoolClient, userId: string): Promise<string> {
  const res = await c.query<{ id: string }>(
    `INSERT INTO orders (user_id, buyer_type, status, currency, subtotal, discount_total, total, price_audience, fx_rate_to_bob)
     VALUES ($1, 'customer', 'paid', 'BOB', 100, 0, 100, 'client', 6.96)
     RETURNING id`,
    [userId],
  );
  return res.rows[0].id;
}

test("AC-P8: solo las solicitudes del usuario de la sesión", async (t) => {
  if (!isHappyPathAvailable()) return t.skip("playnex_test no disponible");
  const pool = await testPool();
  await withTestTransaction(pool, async (c) => {
    const owner = await insertUser(c);
    const stranger = await insertUser(c);

    const own = await insertConversation(c, {
      userId: owner,
      topic: "general",
      createdAt: new Date("2026-12-01T10:00:00Z"),
    });
    const closed = await insertConversation(c, {
      userId: owner,
      topic: "manual_request",
      status: "closed",
      createdAt: new Date("2026-12-02T10:00:00Z"),
      orderId: await insertOrder(c, owner),
    });
    // De otro usuario: nunca aparece.
    await insertConversation(c, { userId: stranger, topic: "general" });
    await insertConversation(c, {
      userId: null,
      guestEmail: "invitado@test.local",
      accessTokenHash: Buffer.from("hash-de-invitado"),
    });

    const list = await listRequests(c, {
      viewer: { kind: "user", userId: owner, role: "customer" },
    });

    assert.equal(list.length, 2);
    assert.deepEqual(list.map((request) => request.id).sort(), [own, closed].sort());
    assert.ok(list[0].createdAt >= list[1].createdAt, "la más reciente primero");
  });
});

test("AC-P8: el DTO no expone datos de invitado, hashes ni IDs internos", async (t) => {
  if (!isHappyPathAvailable()) return t.skip("playnex_test no disponible");
  const pool = await testPool();
  await withTestTransaction(pool, async (c) => {
    const owner = await insertUser(c);
    await insertConversation(c, {
      userId: owner,
      topic: "general",
      accessTokenHash: Buffer.from("hash-que-no-debe-salir"),
    });

    const list = await listRequests(c, {
      viewer: { kind: "user", userId: owner, role: "customer" },
    });
    assert.equal(list.length, 1);
    const request = list[0];

    assert.deepEqual(Object.keys(request).sort(), [
      "canClose",
      "closeBlockedReason",
      "closedAt",
      "createdAt",
      "id",
      "lastMessageAt",
      "note",
      "refund",
      "status",
      "topic",
    ]);
    const serialized = JSON.stringify(list);
    for (const forbidden of [
      "guest_email",
      "guestEmail",
      "access_token_hash",
      "accessTokenHash",
      "orderId",
      "order_id",
      "hash-que-no-debe-salir",
    ]) {
      assert.equal(serialized.includes(forbidden), false, `no debe exponer ${forbidden}`);
    }
  });
});

test("AC-P8: reembolso asociado se muestra por estado, sin motivo interno", async (t) => {
  if (!isHappyPathAvailable()) return t.skip("playnex_test no disponible");
  const pool = await testPool();
  await withTestTransaction(pool, async (c) => {
    const owner = await insertUser(c);
    const orderId = await insertOrder(c, owner);
    const conversationId = await insertConversation(c, {
      userId: owner,
      topic: "manual_request",
      orderId,
    });
    const productId = randomUUID();
    await c.query(`INSERT INTO products (id, title, slug, status) VALUES ($1, 'P', $2, 'active')`, [
      productId,
      `soporte-${productId}`,
    ]);
    const variantId = randomUUID();
    await c.query(
      `INSERT INTO product_variants (id, product_id, name, fulfillment_type, price_mode, list_price, is_enabled)
       VALUES ($1, $2, 'v', 'own_stock', 'fixed', 100, true)`,
      [variantId, productId],
    );
    const item = await c.query<{ id: string }>(
      `INSERT INTO order_items (
         order_id, variant_id, product_title, variant_name, fulfillment_type,
         quantity, list_price, unit_price, line_total, fulfillment_status
       ) VALUES ($1, $2, 'P', 'v', 'own_stock', 1, 100, 100, 100, 'delivered')
       RETURNING id`,
      [orderId, variantId],
    );
    const payment = await c.query<{ id: string }>(
      `INSERT INTO payments (
         order_id, method_code, status, currency, amount_expected, amount_received,
         amount_bob, confirmed_at
       ) VALUES ($1, 'qr_bob', 'confirmed', 'BOB', 100, 100, 100, now())
       RETURNING id`,
      [orderId],
    );
    await c.query(
      `INSERT INTO refunds (order_id, payment_id, order_item_id, conversation_id, amount_bob, destination, status, reason, requested_by)
       VALUES ($1, $2, $3, $4, 100, 'wallet', 'requested', 'motivo interno de revision', $5)`,
      [orderId, payment.rows[0].id, item.rows[0].id, conversationId, owner],
    );

    const list = await listRequests(c, {
      viewer: { kind: "user", userId: owner, role: "customer" },
    });
    assert.equal(list.length, 1);
    assert.equal(list[0].refund?.status, "requested");
    assert.equal(
      JSON.stringify(list).includes("motivo interno de revision"),
      false,
      "el motivo interno nunca sale",
    );
  });
});

test("AC-P8: sin sesión de usuario la lista no se sirve", async (t) => {
  if (!isHappyPathAvailable()) return t.skip("playnex_test no disponible");
  const pool = await testPool();
  await withTestTransaction(pool, async (c) => {
    const owner = await insertUser(c);
    await insertConversation(c, { userId: owner });

    await assert.rejects(
      () => listRequests(c, { viewer: { kind: "none" } }),
      (error: unknown) => error instanceof BusinessError,
    );
  });
});

test("AC-P8: la pantalla de Cuenta es dinámica y no ofrece canales retirados", async () => {
  const { readFile } = await import("node:fs/promises");
  const source = await readFile(
    "src/app/(cuenta)/cuenta/soporte-garantias/page.tsx",
    "utf8",
  );
  assert.equal(source.includes('dynamic = "force-dynamic"'), true);
  assert.equal(/wa\.me|whatsapp\.com/i.test(source), false, "sin canal WhatsApp");
  assert.equal(
    /create-ticket|createRequest\(/i.test(source),
    false,
    "esta pantalla no crea solicitudes",
  );
  assert.equal(source.includes("listRequests"), true, "consume el lector de Entrega-Chat");
});

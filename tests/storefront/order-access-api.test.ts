/**
 * U7/T23-T25 — recuperar, reclamar y vincular pedidos (AC-SF-19, AC-SF-20, AC-SF-21).
 * Se prueba el caso de uso real (routes delgados) + el mapeo HTTP de los códigos.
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
} from "../../scripts/pg-test-harness.mjs";
import {
  EMAIL_NOT_VERIFIED,
  ERROR_HTTP_STATUS,
  ORDER_NOT_FOUND,
  UNAUTHENTICATED,
} from "../../src/lib/errors/codes.ts";
import { BusinessError } from "../../src/lib/errors/problem.ts";
import {
  claimOrderIssue,
  linkGuestOrderToUser,
  recoverOrdersByGuestEmail,
} from "../../src/features/checkout/lib/order-access.ts";
import type { Queryable } from "../../src/features/product-detail/lib/price-fx.ts";
import type { SessionDTO } from "../../src/lib/session/types.ts";
import { generateOpaqueToken } from "../../src/lib/tokens/opaque-token.ts";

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

function queryable(client: PoolClient): Queryable {
  return {
    query: ((text: string, params?: unknown[]) =>
      client.query(text, params)) as Queryable["query"],
  };
}

async function seedUser(client: PoolClient, role: "customer" | "admin" = "customer"): Promise<string> {
  const id = randomUUID();
  await client.query(
    `INSERT INTO users (id, email, password_hash, role) VALUES ($1, $2, 'x', $3)`,
    [id, `u-${id}@test.local`, role],
  );
  return id;
}

async function seedOrder(
  client: PoolClient,
  opts: { guestEmail: string | null; userId: string | null; createdAtOffset?: string },
): Promise<{ orderId: string; token: string; publicCode: string }> {
  const { plaintext, hash } = generateOpaqueToken();
  const result = await client.query<{ id: string; public_code: string }>(
    `INSERT INTO orders (
       user_id, guest_email, buyer_type, access_token_hash, status,
       currency, subtotal, discount_total, total, expires_at, created_ip,
       price_audience, fx_rate_to_bob, created_at
     ) VALUES (
       $1, $2, $3, $4, 'pending_payment',
       'BOB', 10.00, 0, 10.00, now() + interval '20 minutes', NULL, 'client', 6.960000,
       now() - $5::interval
     ) RETURNING id, public_code`,
    [
      opts.userId,
      opts.guestEmail,
      opts.userId ? "customer" : "guest",
      hash,
      opts.createdAtOffset ?? "0 seconds",
    ],
  );
  return {
    orderId: result.rows[0].id,
    token: plaintext,
    publicCode: result.rows[0].public_code,
  };
}

test("recover: email sin pedidos → lista vacía; con pedidos → hasta 10, más nuevos primero", async (t) => {
  if (!isHappyPathAvailable()) {
    t.skip("playnex_test no disponible");
    return;
  }
  const pool = await testPool();
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const email = `recover-${randomUUID()}@test.local`;

    const empty = await recoverOrdersByGuestEmail(queryable(client), email);
    assert.deepEqual(empty, []);

    const created: string[] = [];
    for (let i = 0; i < 12; i += 1) {
      const order = await seedOrder(client, {
        guestEmail: email,
        userId: null,
        createdAtOffset: `${i} minutes`,
      });
      created.push(order.publicCode);
    }

    const rows = await recoverOrdersByGuestEmail(queryable(client), `  ${email.toUpperCase()}  `);
    assert.equal(rows.length, 10, "tope de 10 pedidos");
    assert.equal(new Set(rows.map((row) => row.publicCode)).size, 10);
    assert.deepEqual(Object.keys(rows[0]).sort(), [
      "createdAt",
      "currency",
      "publicCode",
      "status",
      "total",
    ]);
    // El más nuevo (offset 0) va primero; los dos más viejos quedan afuera.
    assert.equal(rows[0].publicCode, created[0]);
    assert.equal(rows.some((row) => row.publicCode === created[11]), false);
  } finally {
    await client.query("ROLLBACK");
    client.release();
  }
});

test("claim: dueño de la sesión → conversación idempotente (AC-SF-20)", async (t) => {
  if (!isHappyPathAvailable()) {
    t.skip("playnex_test no disponible");
    return;
  }
  const pool = await testPool();
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const userId = await seedUser(client);
    const order = await seedOrder(client, { guestEmail: null, userId });
    const session: SessionDTO = { userId, role: "customer" };

    const first = await claimOrderIssue({
      db: queryable(client),
      orderId: order.orderId,
      session,
      guestEmail: null,
    });
    const second = await claimOrderIssue({
      db: queryable(client),
      orderId: order.orderId,
      session,
      guestEmail: null,
    });
    assert.equal(second.conversationId, first.conversationId);

    const count = await client.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM conversations WHERE order_id = $1`,
      [order.orderId],
    );
    assert.equal(count.rows[0].n, 1);
  } finally {
    await client.query("ROLLBACK");
    client.release();
  }
});

test("claim: pedido ajeno, email incorrecto o inexistente → ORDER_NOT_FOUND (AC-SF-20)", async (t) => {
  if (!isHappyPathAvailable()) {
    t.skip("playnex_test no disponible");
    return;
  }
  const pool = await testPool();
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const ownerId = await seedUser(client);
    const intruderId = await seedUser(client);
    const ownOrder = await seedOrder(client, { guestEmail: null, userId: ownerId });
    const guestOrder = await seedOrder(client, { guestEmail: "duena@test.local", userId: null });

    const notFound = (error: unknown) =>
      error instanceof BusinessError && error.code === ORDER_NOT_FOUND;

    await assert.rejects(
      () =>
        claimOrderIssue({
          db: queryable(client),
          orderId: ownOrder.orderId,
          session: { userId: intruderId, role: "customer" },
          guestEmail: null,
        }),
      notFound,
    );

    await assert.rejects(
      () =>
        claimOrderIssue({
          db: queryable(client),
          orderId: guestOrder.orderId,
          session: null,
          guestEmail: "otro@test.local",
        }),
      notFound,
    );

    await assert.rejects(
      () =>
        claimOrderIssue({
          db: queryable(client),
          orderId: randomUUID(),
          session: null,
          guestEmail: "duena@test.local",
        }),
      notFound,
    );

    // El email correcto del invitado SÍ abre la conversación.
    const ok = await claimOrderIssue({
      db: queryable(client),
      orderId: guestOrder.orderId,
      session: null,
      guestEmail: "duena@test.local",
    });
    assert.ok(ok.conversationId);

    const conversations = await client.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM conversations WHERE order_id = ANY($1::uuid[])`,
      [[ownOrder.orderId, guestOrder.orderId]],
    );
    assert.equal(conversations.rows[0].n, 1, "solo la solicitud autorizada");
  } finally {
    await client.query("ROLLBACK");
    client.release();
  }
});

test("link: fail-closed EMAIL_NOT_VERIFIED y el pedido no se modifica (AC-SF-21)", async (t) => {
  if (!isHappyPathAvailable()) {
    t.skip("playnex_test no disponible");
    return;
  }
  const pool = await testPool();
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const userId = await seedUser(client);
    const order = await seedOrder(client, { guestEmail: "invitado@test.local", userId: null });

    await assert.rejects(
      () =>
        linkGuestOrderToUser({
          db: queryable(client),
          orderId: order.orderId,
          session: { userId, role: "customer" },
          emailVerified: false,
        }),
      (error: unknown) =>
        error instanceof BusinessError && error.code === EMAIL_NOT_VERIFIED,
    );

    const row = await client.query<{ user_id: string | null; guest_email: string | null }>(
      `SELECT user_id, guest_email FROM orders WHERE id = $1`,
      [order.orderId],
    );
    assert.equal(row.rows[0].user_id, null);
    assert.equal(row.rows[0].guest_email, "invitado@test.local");
  } finally {
    await client.query("ROLLBACK");
    client.release();
  }
});

test("mapeo HTTP: 401 sin sesión, 403 sin email verificado, 404 token desconocido (AC-SF-15/21)", () => {
  assert.equal(ERROR_HTTP_STATUS[UNAUTHENTICATED], 401);
  assert.equal(ERROR_HTTP_STATUS[EMAIL_NOT_VERIFIED], 403);
  assert.equal(ERROR_HTTP_STATUS[ORDER_NOT_FOUND], 404);
});

/**
 * AC-SF-21 — `link` resuelve `emailVerified` del read-model de Cuenta.
 *
 * Los tres caminos del guard (401 sin sesión, 403 no verificado / cuenta
 * inexistente, 200 verificado) se prueban con un fake del loader y un pedido de
 * invitado real en PG. El 404 de token inválido o ya vinculado no cambia.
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
import {
  EMAIL_NOT_VERIFIED,
  ORDER_NOT_FOUND,
  UNAUTHENTICATED,
} from "../../src/lib/errors/codes.ts";
import { BusinessError, toProblemResponse } from "../../src/lib/errors/problem.ts";
import type { SessionDTO } from "../../src/lib/session/types.ts";
import { generateOpaqueToken } from "../../src/lib/tokens/opaque-token.ts";
import { linkOrderForSession } from "../../src/features/checkout/lib/link-order.ts";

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

/** Status HTTP real que el route devolvería para ese error. */
function httpStatus(error: unknown): number {
  assert.ok(error instanceof BusinessError, `se esperaba BusinessError, llegó ${String(error)}`);
  return toProblemResponse(error).status;
}

async function insertUser(c: PoolClient): Promise<string> {
  const res = await c.query<{ id: string }>(
    `INSERT INTO users (email, password_hash, full_name, role)
     VALUES ($1, 'fixture-hash', 'Fixture Link', 'customer')
     RETURNING id`,
    [`link-${randomUUID()}@test.local`],
  );
  return res.rows[0].id;
}

/** Pedido de invitado con token de acceso conocido. */
async function insertGuestOrder(c: PoolClient): Promise<{ orderId: string; token: string }> {
  const { plaintext, hash } = generateOpaqueToken();
  const res = await c.query<{ id: string }>(
    `INSERT INTO orders (
       guest_email, buyer_type, access_token_hash, status, currency,
       subtotal, discount_total, total, price_audience, fx_rate_to_bob
     ) VALUES ($1, 'guest', $2, 'paid', 'BOB', 100, 0, 100, 'client', 6.96)
     RETURNING id`,
    [`invitado-${randomUUID()}@test.local`, hash],
  );
  return { orderId: res.rows[0].id, token: plaintext };
}

function session(userId: string): SessionDTO {
  return { userId, role: "customer" };
}

test("AC-SF-21: sin sesión → 401 UNAUTHENTICATED", async (t) => {
  if (!isHappyPathAvailable()) return t.skip("playnex_test no disponible");
  const pool = await testPool();
  await withTestTransaction(pool, async (c) => {
    const { token } = await insertGuestOrder(c);
    const error = await linkOrderForSession({ db: c, token, session: null }).catch(
      (err: unknown) => err,
    );
    assert.equal(httpStatus(error), 401);
    assert.equal((error as BusinessError).code, UNAUTHENTICATED);
  });
});

test("AC-SF-21: email sin verificar → 403 EMAIL_NOT_VERIFIED y no vincula", async (t) => {
  if (!isHappyPathAvailable()) return t.skip("playnex_test no disponible");
  const pool = await testPool();
  await withTestTransaction(pool, async (c) => {
    const userId = await insertUser(c);
    const { orderId, token } = await insertGuestOrder(c);

    const error = await linkOrderForSession({
      db: c,
      token,
      session: session(userId),
      loadSettings: async () => ({ emailVerified: false }),
    }).catch((err: unknown) => err);

    assert.equal(httpStatus(error), 403);
    assert.equal((error as BusinessError).code, EMAIL_NOT_VERIFIED);

    const row = await c.query<{ user_id: string | null; buyer_type: string }>(
      `SELECT user_id, buyer_type FROM orders WHERE id = $1`,
      [orderId],
    );
    assert.equal(row.rows[0].user_id, null);
    assert.equal(row.rows[0].buyer_type, "guest");
  });
});

test("AC-SF-21: cuenta inexistente (loader null) → 403 fail-closed", async (t) => {
  if (!isHappyPathAvailable()) return t.skip("playnex_test no disponible");
  const pool = await testPool();
  await withTestTransaction(pool, async (c) => {
    const userId = await insertUser(c);
    const { orderId, token } = await insertGuestOrder(c);

    const error = await linkOrderForSession({
      db: c,
      token,
      session: session(userId),
      loadSettings: async () => null,
    }).catch((err: unknown) => err);

    assert.equal(httpStatus(error), 403);
    assert.equal((error as BusinessError).code, EMAIL_NOT_VERIFIED);

    const row = await c.query<{ user_id: string | null }>(
      `SELECT user_id FROM orders WHERE id = $1`,
      [orderId],
    );
    assert.equal(row.rows[0].user_id, null);
  });
});

test("AC-SF-21: email verificado → vincula el pedido (200)", async (t) => {
  if (!isHappyPathAvailable()) return t.skip("playnex_test no disponible");
  const pool = await testPool();
  await withTestTransaction(pool, async (c) => {
    const userId = await insertUser(c);
    const { orderId, token } = await insertGuestOrder(c);

    await linkOrderForSession({
      db: c,
      token,
      session: session(userId),
      loadSettings: async () => ({ emailVerified: true }),
    });

    const row = await c.query<{ user_id: string | null; buyer_type: string; guest_email: string | null }>(
      `SELECT user_id, buyer_type, guest_email FROM orders WHERE id = $1`,
      [orderId],
    );
    assert.equal(row.rows[0].user_id, userId);
    assert.equal(row.rows[0].buyer_type, "customer");
    assert.equal(row.rows[0].guest_email, null);
  });
});

test("AC-SF-21: el loader recibe el usuario de la SESIÓN, no un id del request", async (t) => {
  if (!isHappyPathAvailable()) return t.skip("playnex_test no disponible");
  const pool = await testPool();
  await withTestTransaction(pool, async (c) => {
    const userId = await insertUser(c);
    const { token } = await insertGuestOrder(c);
    const seen: string[] = [];

    await linkOrderForSession({
      db: c,
      token,
      session: session(userId),
      loadSettings: async (_db, id) => {
        seen.push(id);
        return { emailVerified: true };
      },
    });

    assert.deepEqual(seen, [userId]);
  });
});

test("AC-SF-21: token inválido o pedido ya vinculado → 404", async (t) => {
  if (!isHappyPathAvailable()) return t.skip("playnex_test no disponible");
  const pool = await testPool();
  await withTestTransaction(pool, async (c) => {
    const userId = await insertUser(c);
    const loadSettings = async () => ({ emailVerified: true });

    const missing = await linkOrderForSession({
      db: c,
      token: randomBytes(16).toString("base64url"),
      session: session(userId),
      loadSettings,
    }).catch((err: unknown) => err);
    assert.equal(httpStatus(missing), 404);
    assert.equal((missing as BusinessError).code, ORDER_NOT_FOUND);

    const { token } = await insertGuestOrder(c);
    await linkOrderForSession({ db: c, token, session: session(userId), loadSettings });
    // Segundo POST con el mismo token: ya no es un pedido de invitado.
    const again = await linkOrderForSession({
      db: c,
      token,
      session: session(userId),
      loadSettings,
    }).catch((err: unknown) => err);
    assert.equal(httpStatus(again), 404);
  });
});

test("AC-SF-21: el route delega en el guard y no hardcodea el flag", async () => {
  const { readFile } = await import("node:fs/promises");
  const source = await readFile("src/app/api/orders/[token]/link/route.ts", "utf8");
  assert.equal(source.includes("linkOrderForSession"), true);
  assert.equal(
    /emailVerified:\s*false/.test(source),
    false,
    "el flag no se hardcodea: sale del read-model de Cuenta",
  );
});

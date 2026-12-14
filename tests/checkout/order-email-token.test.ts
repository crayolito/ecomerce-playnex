/**
 * AC-EM-18 / AC-EM-10 — token de correo del invitado (`order_access_tokens`).
 *
 * Runtime contra el esquema real (0023): emisión con hash-only, resolución con
 * `purpose` + TTL + revocación, reloj inyectado, concurrencia de lectura y purga
 * acotada. El plaintext nunca se persiste.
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
import { hashOpaqueToken } from "../../src/lib/tokens/opaque-token.ts";
import {
  EMAIL_DELIVERY_TOKEN_TTL_DAYS,
  issueEmailDeliveryToken,
  purgeExpiredOrderAccessTokens,
  resolveEmailDeliveryToken,
} from "../../src/features/checkout/lib/order-access.ts";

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

async function seedGuestOrder(db: PoolClient): Promise<string> {
  const id = randomUUID();
  await db.query(
    `INSERT INTO orders
       (id, guest_email, buyer_type, status, price_audience, fx_rate_to_bob, subtotal, total)
     VALUES ($1, $2, 'guest', 'paid', 'client', 1, 10, 10)`,
    [id, `guest-${id.slice(0, 8)}@test.local`],
  );
  return id;
}

const DAY_MS = 24 * 60 * 60 * 1_000;

test("AC-EM-18: emite hash-only con purpose email_delivery y TTL de 30 días", async (t) => {
  if (!isHappyPathAvailable()) return t.skip("playnex_test no disponible");
  const pool = await testPool();
  await withTestTransaction(pool, async (c) => {
    const orderId = await seedGuestOrder(c);
    const now = new Date("2026-12-01T12:00:00.000Z");
    const issued = await issueEmailDeliveryToken(c, { orderId, now });

    assert.equal(
      issued.expiresAt.getTime(),
      now.getTime() + EMAIL_DELIVERY_TOKEN_TTL_DAYS * DAY_MS,
    );
    assert.ok(issued.plaintext.length > 0);

    const stored = await c.query<{
      order_id: string;
      purpose: string;
      token_hash: Buffer;
      created_at: Date;
      expires_at: Date;
      revoked_at: Date | null;
    }>(
      `SELECT order_id, purpose, token_hash, created_at, expires_at, revoked_at
       FROM order_access_tokens WHERE order_id = $1`,
      [orderId],
    );
    assert.equal(stored.rows.length, 1);
    const row = stored.rows[0];
    assert.equal(row.purpose, "email_delivery");
    assert.equal(row.order_id, orderId);
    assert.equal(row.revoked_at, null);
    // Solo sha256(32 bytes): el plaintext no está en la tabla.
    assert.equal(row.token_hash.length, 32);
    assert.deepEqual(
      Buffer.from(row.token_hash),
      hashOpaqueToken(issued.plaintext),
    );
    assert.equal(row.expires_at.getTime(), issued.expiresAt.getTime());
  });
});

test("AC-EM-18: resuelve el pedido por token vigente", async (t) => {
  if (!isHappyPathAvailable()) return t.skip("playnex_test no disponible");
  const pool = await testPool();
  await withTestTransaction(pool, async (c) => {
    const orderId = await seedGuestOrder(c);
    const now = new Date("2026-12-01T12:00:00.000Z");
    const { plaintext } = await issueEmailDeliveryToken(c, { orderId, now });

    const resolved = await resolveEmailDeliveryToken(c, plaintext, now);
    assert.deepEqual(resolved, { orderId });
    assert.equal(await resolveEmailDeliveryToken(c, "inventado", now), null);
  });
});

test("AC-EM-18: expirado y revocado ⇒ null (404 uniforme)", async (t) => {
  if (!isHappyPathAvailable()) return t.skip("playnex_test no disponible");
  const pool = await testPool();
  await withTestTransaction(pool, async (c) => {
    const orderId = await seedGuestOrder(c);
    const now = new Date("2026-12-01T12:00:00.000Z");
    const expired = await issueEmailDeliveryToken(c, { orderId, now });
    const revoked = await issueEmailDeliveryToken(c, { orderId, now });

    const vigente = await resolveEmailDeliveryToken(c, expired.plaintext, now);
    assert.equal(vigente?.orderId, orderId);
    const afterExpiry = new Date(
      now.getTime() + (EMAIL_DELIVERY_TOKEN_TTL_DAYS + 1) * DAY_MS,
    );
    assert.equal(
      await resolveEmailDeliveryToken(c, expired.plaintext, afterExpiry),
      null,
    );

    await c.query(
      `UPDATE order_access_tokens SET revoked_at = $2
       WHERE order_id = $1 AND token_hash = $3`,
      [orderId, now.toISOString(), hashOpaqueToken(revoked.plaintext)],
    );
    assert.equal(
      await resolveEmailDeliveryToken(c, revoked.plaintext, now),
      null,
    );
  });
});

test("AC-EM-18: lecturas concurrentes del mismo token devuelven el mismo pedido", async (t) => {
  if (!isHappyPathAvailable()) return t.skip("playnex_test no disponible");
  const pool = await testPool();
  await withTestTransaction(pool, async (c) => {
    const orderId = await seedGuestOrder(c);
    const now = new Date("2026-12-01T12:00:00.000Z");
    const { plaintext } = await issueEmailDeliveryToken(c, { orderId, now });

    const resolved = await Promise.all(
      Array.from({ length: 8 }, () =>
        resolveEmailDeliveryToken(c, plaintext, now),
      ),
    );
    assert.ok(resolved.every((entry) => entry?.orderId === orderId));
  });
});

test("AC-EM-10: la purga solo borra vencidos hace más de 30 días y respeta el limit", async (t) => {
  if (!isHappyPathAvailable()) return t.skip("playnex_test no disponible");
  const pool = await testPool();
  await withTestTransaction(pool, async (c) => {
    const orderId = await seedGuestOrder(c);
    const now = new Date("2026-12-01T12:00:00.000Z");
    const oldEmission = new Date(now.getTime() - 61 * DAY_MS);
    const recentEmission = new Date(now.getTime() - 5 * DAY_MS);

    const staleA = await issueEmailDeliveryToken(c, {
      orderId,
      now: oldEmission,
    });
    const staleB = await issueEmailDeliveryToken(c, {
      orderId,
      now: oldEmission,
    });
    const fresh = await issueEmailDeliveryToken(c, {
      orderId,
      now: recentEmission,
    });

    // Tope de 1: borra un solo vencido y no toca el vigente.
    assert.equal(
      await purgeExpiredOrderAccessTokens(c, { now, limit: 1 }),
      1,
    );
    const remaining = await c.query<{ id: string }>(
      `SELECT id FROM order_access_tokens WHERE order_id = $1`,
      [orderId],
    );
    assert.equal(remaining.rows.length, 2);
    assert.equal(
      await resolveEmailDeliveryToken(c, fresh.plaintext, now).then(
        (entry) => entry?.orderId,
      ),
      orderId,
    );

    // Sin tope explícito completa la limpieza de los dos vencidos restantes.
    assert.equal(await purgeExpiredOrderAccessTokens(c, { now }), 1);
    const stillFresh = await c.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM order_access_tokens WHERE order_id = $1`,
      [orderId],
    );
    assert.equal(stillFresh.rows[0].n, 1);
    assert.equal(
      await resolveEmailDeliveryToken(c, staleA.plaintext, now),
      null,
    );
    assert.equal(
      await resolveEmailDeliveryToken(c, staleB.plaintext, now),
      null,
    );
  });
});

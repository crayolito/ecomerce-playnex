/**
 * Runtime de Cuenta contra `playnex_test` real (verify → gate de BD efímera).
 *
 * Cubre lo que tsc/lint no ven: las queries de las pantallas (resumen, pedidos,
 * billetera) ejecutadas sobre el esquema real, el consumo atómico de tokens bajo
 * concurrencia, y los casos de uso de verificación/reset con sus rollbacks.
 * Sin `playnex_test` disponible los casos PG se auto-gatean (skip).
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
import type { Queryable } from "../../src/lib/db/queryable.ts";
import {
  ACCESS_NOT_ALLOWED,
  PASSWORD_POLICY_VIOLATION,
  TOKEN_INVALID,
} from "../../src/lib/errors/codes.ts";
import { BusinessError } from "../../src/lib/errors/problem.ts";
import { loadAccountOrders } from "../../src/lib/account/queries/account-orders.ts";
import {
  loadAccountSettings,
  loadAccountSummary,
} from "../../src/lib/account/queries/account-summary.ts";
import { loadAccountWallet } from "../../src/lib/account/queries/account-wallet.ts";
import { updateAccountProfile } from "../../src/lib/account/queries/account-profile.ts";
import { issueUserToken } from "../../src/lib/account/tokens/issue-user-token.ts";
import { consumeUserToken } from "../../src/lib/account/tokens/consume-user-token.ts";
import { USER_TOKEN_TTL_MS } from "../../src/lib/account/tokens/user-token-policy.ts";
import { confirmEmailVerification } from "../../src/features/cuenta/application/email-verification.ts";
import {
  completePasswordReset,
  requestPasswordReset,
} from "../../src/features/cuenta/application/password-reset.ts";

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

/** IP única y sin reciclado: el rate limit comparte mapa en memoria por proceso. */
let ipCounter = 0;
function nextIp(): string {
  ipCounter += 1;
  return `198.51.${Math.floor(ipCounter / 254) % 254}.${(ipCounter % 254) + 1}`;
}

type UserRow = { id: string; email: string };

async function insertUser(
  db: Queryable,
  opts: { verified?: boolean; status?: "active" | "suspended"; deleted?: boolean } = {},
): Promise<UserRow> {
  const email = `cuenta-${randomUUID()}@test.local`;
  const res = await db.query<UserRow>(
    `INSERT INTO users (email, password_hash, full_name, phone, status, email_verified_at, deleted_at)
     VALUES ($1, 'fixture-hash', 'Fixture Cuenta', '+59170000000', $2, $3, $4)
     RETURNING id, email::text AS email`,
    [
      email,
      opts.status ?? "active",
      opts.verified ? new Date().toISOString() : null,
      opts.deleted ? new Date().toISOString() : null,
    ],
  );
  return res.rows[0];
}

async function seedVariant(db: Queryable): Promise<string> {
  const slug = `cuenta-${randomUUID()}`;
  const product = await db.query<{ id: string }>(
    `INSERT INTO products (title, slug, status) VALUES ($1, $2, 'active') RETURNING id`,
    [`Producto ${slug}`, slug],
  );
  // `ck_variant_provider_link`: own_stock exige price_mode 'fixed' y provider_variant_id NULL.
  const variant = await db.query<{ id: string }>(
    `INSERT INTO product_variants (product_id, name, fulfillment_type, price_mode, list_price, is_enabled)
     VALUES ($1, 'Base', 'own_stock', 'fixed', 100, true) RETURNING id`,
    [product.rows[0].id],
  );
  return variant.rows[0].id;
}

async function seedOrder(
  db: Queryable,
  input: { userId: string; variantId: string; createdAt: Date; status?: string },
): Promise<{ id: string; publicCode: string }> {
  const order = await db.query<{ id: string; public_code: string }>(
    `INSERT INTO orders (
       user_id, buyer_type, status, currency, subtotal, discount_total, total,
       price_audience, fx_rate_to_bob, created_at
     ) VALUES ($1, 'customer', $2, 'BOB', 100, 0, 100, 'client', 6.96, $3)
     RETURNING id, public_code`,
    [input.userId, input.status ?? "completed", input.createdAt.toISOString()],
  );
  const item = await db.query<{ id: string }>(
    `INSERT INTO order_items (
       order_id, variant_id, product_title, variant_name, fulfillment_type,
       quantity, list_price, unit_price, line_total, fulfillment_status
     ) VALUES ($1, $2, 'Producto Fixture', 'Base', 'own_stock', 1, 100, 100, 100, 'delivered')
     RETURNING id`,
    [order.rows[0].id, input.variantId],
  );
  await db.query(
    `INSERT INTO deliveries (order_item_id, source, status, content_enc, delivered_at)
     VALUES ($1, 'own_stock', 'delivered', '\\x00'::bytea, $2)`,
    [item.rows[0].id, input.createdAt.toISOString()],
  );
  return { id: order.rows[0].id, publicCode: order.rows[0].public_code };
}

/** Fixtures commiteadas: los casos de uso abren su propia conexión/TX. */
async function cleanupCommitted(
  pool: Pool,
  ids: { users: string[]; products: string[] },
): Promise<void> {
  const userIds = ids.users;
  if (userIds.length > 0) {
    await pool.query(`DELETE FROM user_tokens WHERE user_id = ANY($1::uuid[])`, [userIds]);
    await pool.query(`DELETE FROM sessions WHERE user_id = ANY($1::uuid[])`, [userIds]);
    await pool.query(`DELETE FROM registration_ip_observations WHERE user_id = ANY($1::uuid[])`, [
      userIds,
    ]);
    await pool.query(`DELETE FROM user_device_fingerprints WHERE user_id = ANY($1::uuid[])`, [
      userIds,
    ]);
    // `wallet_ledger` es append-only (trigger forbid_mutation): los fixtures
    // commiteados no lo tocan; si alguna vez lo hicieran, la FK impide el DELETE
    // de `wallets` y el test falla a la vista, no en silencio.
    await pool.query(`DELETE FROM wallets WHERE user_id = ANY($1::uuid[])`, [userIds]);
    await pool.query(
      `DELETE FROM deliveries WHERE order_item_id IN (
         SELECT oi.id FROM order_items oi
           JOIN orders o ON o.id = oi.order_id
          WHERE o.user_id = ANY($1::uuid[]))`,
      [userIds],
    );
    await pool.query(
      `DELETE FROM order_items WHERE order_id IN (
         SELECT id FROM orders WHERE user_id = ANY($1::uuid[]))`,
      [userIds],
    );
    await pool.query(`DELETE FROM orders WHERE user_id = ANY($1::uuid[])`, [userIds]);
    await pool.query(`DELETE FROM users WHERE id = ANY($1::uuid[])`, [userIds]);
  }
  for (const productId of ids.products) {
    await pool.query(`DELETE FROM product_variants WHERE product_id = $1`, [productId]);
    await pool.query(`DELETE FROM products WHERE id = $1`, [productId]);
  }
}

test("AC-P9 runtime: actualizar perfil respeta la allowlist (solo fullName y phone)", async (t) => {
  if (!isHappyPathAvailable()) return t.skip("playnex_test no disponible");
  const pool = await testPool();
  await withTestTransaction(pool, async (c) => {
    const user = await insertUser(c);

    const nameOnly = await updateAccountProfile(c, user.id, { fullName: "Nombre Nuevo" });
    assert.ok(nameOnly);
    assert.equal(nameOnly.fullName, "Nombre Nuevo");
    assert.equal(nameOnly.phone, "+59170000000", "phone no enviado no se toca");

    const clearedPhone = await updateAccountProfile(c, user.id, { phone: null });
    assert.ok(clearedPhone);
    assert.equal(clearedPhone.fullName, "Nombre Nuevo", "fullName no enviado no se toca");
    assert.equal(clearedPhone.phone, null, "phone null limpia");

    const both = await updateAccountProfile(c, user.id, {
      fullName: "Otro Nombre",
      phone: "+59171111111",
    });
    assert.deepEqual(both, { fullName: "Otro Nombre", phone: "+59171111111" });

    const row = await c.query<{ email: string; role: string; status: string; email_verified_at: Date | null }>(
      `SELECT email::text AS email, role, status, email_verified_at FROM users WHERE id = $1`,
      [user.id],
    );
    assert.equal(row.rows[0].email, user.email, "email intacto");
    assert.equal(row.rows[0].role, "customer", "rol intacto");
    assert.equal(row.rows[0].status, "active", "estado intacto");
    assert.equal(row.rows[0].email_verified_at, null, "no se puede auto-verificar");

    assert.equal(await updateAccountProfile(c, randomUUID(), { fullName: "Nadie" }), null);
  });
});

test("AC-P1/P9 runtime: resumen y ajustes leen el usuario de la sesión", async (t) => {
  if (!isHappyPathAvailable()) return t.skip("playnex_test no disponible");
  const pool = await testPool();
  await withTestTransaction(pool, async (c) => {
    const user = await insertUser(c);
    await c.query(`INSERT INTO wallets (user_id, balance_usd) VALUES ($1, 120.50)`, [user.id]);
    const variantId = await seedVariant(c);
    await seedOrder(c, { userId: user.id, variantId, createdAt: new Date("2026-12-01T10:00:00Z") });
    await seedOrder(c, { userId: user.id, variantId, createdAt: new Date("2026-12-02T10:00:00Z") });

    const summary = await loadAccountSummary(c, user.id);
    assert.ok(summary);
    assert.equal(summary.fullName, "Fixture Cuenta");
    assert.equal(summary.email, user.email);
    assert.equal(summary.emailVerified, false);
    assert.equal(summary.balanceUsd, "120.50");
    assert.equal(summary.ordersCount, 2);
    assert.deepEqual(
      Object.keys(summary).sort(),
      ["balanceUsd", "email", "emailVerified", "fullName", "ordersCount"],
    );

    const settings = await loadAccountSettings(c, user.id);
    assert.ok(settings);
    assert.equal(settings.phone, "+59170000000");
    assert.equal(settings.emailVerified, false);

    const ghost = await loadAccountSummary(c, randomUUID());
    assert.equal(ghost, null);

    const deleted = await insertUser(c, { deleted: true });
    assert.equal(await loadAccountSummary(c, deleted.id), null);
    assert.equal(await loadAccountSettings(c, deleted.id), null);
  });
});

test("AC-P3/P4 runtime: pedidos paginados por (created_at, id) y aislados por usuario", async (t) => {
  if (!isHappyPathAvailable()) return t.skip("playnex_test no disponible");
  const pool = await testPool();
  await withTestTransaction(pool, async (c) => {
    const owner = await insertUser(c);
    const stranger = await insertUser(c);
    const variantId = await seedVariant(c);

    const base = Date.parse("2026-11-01T00:00:00Z");
    const created: string[] = [];
    for (let i = 0; i < 21; i += 1) {
      const at = new Date(base + i * 60_000);
      const order = await seedOrder(c, { userId: owner.id, variantId, createdAt: at });
      created.push(order.publicCode);
    }
    await seedOrder(c, {
      userId: stranger.id,
      variantId,
      createdAt: new Date(base + 5 * 60_000),
    });

    const page1 = await loadAccountOrders(c, owner.id);
    assert.equal(page1.orders.length, 20);
    assert.ok(page1.nextCursor);
    const page2 = await loadAccountOrders(c, owner.id, page1.nextCursor);
    assert.equal(page2.orders.length, 1);
    assert.equal(page2.nextCursor, null);

    const ids = [...page1.orders, ...page2.orders].map((o) => o.id);
    assert.equal(new Set(ids).size, 21, "sin duplicados entre páginas");

    const firstPageDates = page1.orders.map((o) => Date.parse(o.createdAt));
    assert.deepEqual(firstPageDates, [...firstPageDates].sort((a, b) => b - a), "DESC");

    const newest = page1.orders[0];
    assert.equal(newest.publicCode, created[created.length - 1]);
    assert.equal(newest.items.length, 1);
    assert.equal(newest.items[0].fulfillmentStatus, "delivered");
    assert.equal(newest.items[0].productType, "own_stock");
    assert.equal(newest.items[0].refundStatus, null);
    assert.ok(newest.items[0].deliveredAt);
    assert.deepEqual(
      Object.keys(newest).sort(),
      ["createdAt", "currency", "displayCurrency", "displayTotal", "id", "items", "publicCode", "status", "total"],
    );
    assert.deepEqual(
      Object.keys(newest.items[0]).sort(),
      [
        "deliveredAt",
        "fulfillmentStatus",
        "hasDigitalContent",
        "id",
        "imageHeight",
        "imagePublicId",
        "imageVersion",
        "imageWidth",
        "productSlug",
        "productTitle",
        "productType",
        "quantity",
        "refundStatus",
        "variantName",
      ],
    );
    const serialized = JSON.stringify(newest);
    for (const forbidden of [
      "failure_reason",
      "failureReason",
      "external_ref",
      "externalRef",
    ]) {
      assert.equal(serialized.includes(forbidden), false, `no debe filtrarse ${forbidden}`);
    }

    const other = await loadAccountOrders(c, stranger.id);
    assert.equal(other.orders.length, 1);
    assert.notEqual(other.orders[0].publicCode, newest.publicCode);

    const none = await loadAccountOrders(c, randomUUID());
    assert.deepEqual(none, { orders: [], nextCursor: null });

    // Cursor manipulado: se ignora (primera página), nunca 500 por `$3::uuid`.
    assert.equal((await loadAccountOrders(c, owner.id, "garbage")).orders.length, 20);
    assert.equal(
      (await loadAccountOrders(c, owner.id, "2026-11-01T00:00:00Z|no-es-uuid")).orders.length,
      20,
    );
  });
});

test("AC-P7 runtime: billetera solo lectura con cursor por id (ids que cruzan 100)", async (t) => {
  if (!isHappyPathAvailable()) return t.skip("playnex_test no disponible");
  const pool = await testPool();
  await withTestTransaction(pool, async (c) => {
    const user = await insertUser(c);
    const empty = await loadAccountWallet(c, user.id);
    assert.deepEqual(empty, { balanceUsd: "0.00", ledger: [], nextCursor: null });

    await c.query(`INSERT INTO wallets (user_id, balance_usd) VALUES ($1, 300.00)`, [user.id]);
    // Ids explícitos que cruzan una potencia de 10 (p. ej. 99→100), donde
    // `ORDER BY id` con alias texto ordenaría lexicográficamente y rompería el
    // cursor. La base se calcula sobre el máximo real: la secuencia de
    // `wallet_ledger` es global y avanza con cada suite, así que ids fijos
    // colisionan tarde o temprano (y OVERRIDING SYSTEM VALUE no la mueve).
    const maxId = Number(
      (await c.query<{ m: string }>(`SELECT COALESCE(MAX(id), 0)::text AS m FROM wallet_ledger`))
        .rows[0]?.m ?? "0",
    );
    const start = 10 ** String(maxId + 21).length - 20;
    for (let id = start; id <= start + 25; id += 1) {
      await c.query(
        `INSERT INTO wallet_ledger (id, user_id, entry_type, amount_usd, balance_after_usd, idempotency_key, note, created_by)
         OVERRIDING SYSTEM VALUE
         VALUES ($1, $2, 'admin_adjustment', 10, 300, $3, 'fixture', $2)`,
        [id, user.id, `cuenta-fixture-${randomUUID()}`],
      );
    }

    const page1 = await loadAccountWallet(c, user.id);
    // `trg_wallet_ledger_apply` suma cada entrada al saldo: 300 + 26 × 10.
    assert.equal(page1.balanceUsd, "560.00");
    assert.equal(page1.ledger.length, 25);
    assert.ok(page1.nextCursor);
    assert.deepEqual(
      page1.ledger.map((e) => Number(e.id)),
      Array.from({ length: 25 }, (_, i) => start + 25 - i),
      "DESC numérico (no lexicográfico)",
    );
    assert.equal(page1.nextCursor, String(start + 1));
    const latest = page1.ledger[0];
    assert.ok(latest.kind === "usd");
    assert.equal(latest.amountUsd, "10.00");
    assert.equal(latest.balanceAfterUsd, "560.00");

    const page2 = await loadAccountWallet(c, user.id, page1.nextCursor);
    assert.deepEqual(
      page2.ledger.map((e) => Number(e.id)),
      [start],
      "la página 2 no repite ni salta",
    );
    assert.equal(page2.nextCursor, null);
    assert.equal(page2.balanceUsd, "560.00");

    // Cursor manipulado: no debe tirar 500 (bigint/uuid fuera de rango).
    assert.equal((await loadAccountWallet(c, user.id, "99999999999999999999")).ledger.length, 25);
    assert.equal((await loadAccountWallet(c, user.id, "abc")).ledger.length, 25);
    assert.equal((await loadAccountWallet(c, user.id, "-1")).ledger.length, 25);
  });
});

test("AC-T2/T3 runtime: un solo token vigente y consumo único atómico", async (t) => {
  if (!isHappyPathAvailable()) return t.skip("playnex_test no disponible");
  const pool = await testPool();
  await withTestTransaction(pool, async (c) => {
    const user = await insertUser(c);

    const first = await issueUserToken({ userId: user.id, purpose: "email_verify", client: c });
    assert.equal(first.ok, true);
    if (!first.ok) return;

    const second = await issueUserToken({ userId: user.id, purpose: "email_verify", client: c });
    assert.equal(second.ok, true);
    if (!second.ok) return;

    const oldConsume = await consumeUserToken({
      plaintext: first.plaintext,
      purpose: "email_verify",
      client: c,
    });
    assert.deepEqual(oldConsume, { ok: false, code: "TOKEN_INVALID" }, "el anterior quedó invalidado");

    const ok = await consumeUserToken({
      plaintext: second.plaintext,
      purpose: "email_verify",
      client: c,
    });
    assert.equal(ok.ok, true);
    if (!ok.ok) return;
    assert.equal(ok.userId, user.id);

    const replay = await consumeUserToken({
      plaintext: second.plaintext,
      purpose: "email_verify",
      client: c,
    });
    assert.deepEqual(replay, { ok: false, code: "TOKEN_INVALID" }, "un solo uso");

    const wrongPurpose = await issueUserToken({
      userId: user.id,
      purpose: "password_reset",
      client: c,
    });
    assert.equal(wrongPurpose.ok, true);
    if (!wrongPurpose.ok) return;
    const crossPurpose = await consumeUserToken({
      plaintext: wrongPurpose.plaintext,
      purpose: "email_verify",
      client: c,
    });
    assert.equal(crossPurpose.ok, false, "propósito no cruzable");

    const suspended = await insertUser(c, { status: "suspended" });
    const denied = await issueUserToken({
      userId: suspended.id,
      purpose: "email_verify",
      client: c,
    });
    assert.deepEqual(denied, { ok: false, code: "ACCOUNT_NOT_ELIGIBLE" });
  });
});

test("AC-T4 runtime: token vencido con reloj congelado no se consume", async (t) => {
  if (!isHappyPathAvailable()) return t.skip("playnex_test no disponible");
  const pool = await testPool();
  await withTestTransaction(pool, async (c) => {
    const user = await insertUser(c);
    const start = new Date("2026-01-01T00:00:00Z");
    const startClock = { now: () => start };
    const issued = await issueUserToken({
      userId: user.id,
      purpose: "password_reset",
      client: c,
      clock: startClock,
    });
    assert.equal(issued.ok, true);
    if (!issued.ok) return;

    const ttl = USER_TOKEN_TTL_MS.password_reset;
    const justAfter = new Date(start.getTime() + ttl + 1);
    const expired = await consumeUserToken({
      plaintext: issued.plaintext,
      purpose: "password_reset",
      client: c,
      clock: { now: () => justAfter },
    });
    assert.deepEqual(expired, { ok: false, code: "TOKEN_INVALID" });
  });
});

test("AC-T3 runtime concurrencia: N consumos en paralelo → 1 efecto", async (t) => {
  if (!isHappyPathAvailable()) return t.skip("playnex_test no disponible");
  const pool = await testPool();
  const user = await insertUser(pool);
  try {
    const issued = await issueUserToken({
      userId: user.id,
      purpose: "email_verify",
      client: pool as unknown as PoolClient,
    });
    assert.equal(issued.ok, true);
    if (!issued.ok) return;

    const results = await Promise.all(
      Array.from({ length: 5 }, () =>
        consumeUserToken({
          plaintext: issued.plaintext,
          purpose: "email_verify",
          client: pool as unknown as PoolClient,
        }),
      ),
    );
    assert.equal(results.filter((r) => r.ok).length, 1, "exactamente un consumo gana");
    const consumed = await pool.query(
      `SELECT count(*)::int AS n FROM user_tokens WHERE id = $1 AND consumed_at IS NOT NULL`,
      [issued.tokenId],
    );
    assert.equal(consumed.rows[0].n, 1);
  } finally {
    await cleanupCommitted(pool, { users: [user.id], products: [] });
  }
});

test("AC-V3/V4 runtime: confirmar correo es idempotente y de un solo consumo", async (t) => {
  if (!isHappyPathAvailable()) return t.skip("playnex_test no disponible");
  const pool = await testPool();
  const user = await insertUser(pool);
  try {
    const issued = await issueUserToken({
      userId: user.id,
      purpose: "email_verify",
      client: pool as unknown as PoolClient,
    });
    assert.equal(issued.ok, true);
    if (!issued.ok) return;

    const first = await confirmEmailVerification({ token: issued.plaintext, ip: nextIp() }, { pool });
    assert.ok(first.emailVerifiedAt);

    const replay = await confirmEmailVerification(
      { token: issued.plaintext, ip: nextIp() },
      { pool },
    ).catch((e: unknown) => e);
    assert.equal(replay instanceof BusinessError && replay.code === TOKEN_INVALID, true);

    const row = await pool.query(`SELECT email_verified_at FROM users WHERE id = $1`, [user.id]);
    assert.ok(row.rows[0].email_verified_at);

    const again = await issueUserToken({
      userId: user.id,
      purpose: "email_verify",
      client: pool as unknown as PoolClient,
    });
    assert.equal(again.ok, true);
    if (!again.ok) return;
    const idempotent = await confirmEmailVerification(
      { token: again.plaintext, ip: nextIp() },
      { pool },
    );
    assert.equal(idempotent.emailVerifiedAt, first.emailVerifiedAt, "nunca se limpia");
  } finally {
    await cleanupCommitted(pool, { users: [user.id], products: [] });
  }
});

test("AC-R3/R5/R7 runtime: reset consume, cambia hash, revoca sesiones y crea sesión nueva", async (t) => {
  if (!isHappyPathAvailable()) return t.skip("playnex_test no disponible");
  const pool = await testPool();
  const user = await insertUser(pool);
  try {
    await pool.query(
      `INSERT INTO sessions (user_id, token_hash, created_at, expires_at, last_seen_at)
       VALUES ($1, $2, now(), now() + interval '1 day', now())`,
      [user.id, Buffer.from(`old-${randomUUID()}`)],
    );
    const issued = await issueUserToken({
      userId: user.id,
      purpose: "password_reset",
      client: pool as unknown as PoolClient,
    });
    assert.equal(issued.ok, true);
    if (!issued.ok) return;

    const out = await completePasswordReset(
      {
        token: issued.plaintext,
        newPassword: "nueva-clave-123",
        ip: nextIp(),
        fingerprintHeader: null,
      },
      { pool },
    );
    assert.equal(out.session.userId, user.id);
    assert.equal(out.session.role, "customer");
    assert.ok(out.plaintext.length > 0);

    const stored = await pool.query<{ password_hash: string }>(
      `SELECT password_hash FROM users WHERE id = $1`,
      [user.id],
    );
    assert.notEqual(stored.rows[0].password_hash, "fixture-hash");

    const sessions = await pool.query<{ revoked_at: Date | null }>(
      `SELECT revoked_at FROM sessions WHERE user_id = $1 ORDER BY created_at`,
      [user.id],
    );
    assert.equal(sessions.rows.length, 2, "la vieja + la nueva");
    assert.equal(sessions.rows.filter((s) => s.revoked_at != null).length, 1, "revoca la anterior");
    assert.equal(sessions.rows.filter((s) => s.revoked_at == null).length, 1, "conserva la nueva");

    const replay = await completePasswordReset(
      {
        token: issued.plaintext,
        newPassword: "otra-clave-456",
        ip: nextIp(),
        fingerprintHeader: null,
      },
      { pool },
    ).catch((e: unknown) => e);
    assert.equal(replay instanceof BusinessError && replay.code === TOKEN_INVALID, true);
  } finally {
    await cleanupCommitted(pool, { users: [user.id], products: [] });
  }
});

test("AC-R8 runtime: password fuera de política no consume el token", async (t) => {
  if (!isHappyPathAvailable()) return t.skip("playnex_test no disponible");
  const pool = await testPool();
  const user = await insertUser(pool);
  try {
    const issued = await issueUserToken({
      userId: user.id,
      purpose: "password_reset",
      client: pool as unknown as PoolClient,
    });
    assert.equal(issued.ok, true);
    if (!issued.ok) return;

    const err = await completePasswordReset(
      { token: issued.plaintext, newPassword: "corta", ip: nextIp(), fingerprintHeader: null },
      { pool },
    ).catch((e: unknown) => e);
    assert.equal(err instanceof BusinessError && err.code === PASSWORD_POLICY_VIOLATION, true);
    if (err instanceof BusinessError) {
      assert.deepEqual(err.fields, { password: ["too_short"] });
    }

    const token = await pool.query(`SELECT consumed_at FROM user_tokens WHERE id = $1`, [
      issued.tokenId,
    ]);
    assert.equal(token.rows[0].consumed_at, null, "rollback: token intacto");
  } finally {
    await cleanupCommitted(pool, { users: [user.id], products: [] });
  }
});

test("AC-R7 runtime: deny de borde en reset revierte token y hash (sin cookie)", async (t) => {
  if (!isHappyPathAvailable()) return t.skip("playnex_test no disponible");
  const pool = await testPool();
  const user = await insertUser(pool);
  const blockedIp = nextIp();
  try {
    const issued = await issueUserToken({
      userId: user.id,
      purpose: "password_reset",
      client: pool as unknown as PoolClient,
    });
    assert.equal(issued.ok, true);
    if (!issued.ok) return;

    await pool.query(`UPDATE fraud_settings SET block_ip_enabled = true WHERE id = true`);
    await pool.query(`INSERT INTO antifraud_blocked_ips (ip) VALUES ($1)`, [blockedIp]);

    const err = await completePasswordReset(
      {
        token: issued.plaintext,
        newPassword: "nueva-clave-789",
        ip: blockedIp,
        fingerprintHeader: null,
      },
      { pool },
    ).catch((e: unknown) => e);
    assert.equal(err instanceof BusinessError && err.code === ACCESS_NOT_ALLOWED, true);

    const token = await pool.query(`SELECT consumed_at FROM user_tokens WHERE id = $1`, [
      issued.tokenId,
    ]);
    assert.equal(token.rows[0].consumed_at, null, "rollback: token no consumido");
    const stored = await pool.query<{ password_hash: string }>(
      `SELECT password_hash FROM users WHERE id = $1`,
      [user.id],
    );
    assert.equal(stored.rows[0].password_hash, "fixture-hash", "rollback: hash sin cambiar");
    const sessions = await pool.query(
      `SELECT count(*)::int AS n FROM sessions WHERE user_id = $1`,
      [user.id],
    );
    assert.equal(sessions.rows[0].n, 0, "sin sesión creada");
  } finally {
    await pool.query(`DELETE FROM antifraud_blocked_ips WHERE ip = $1`, [blockedIp]);
    await pool.query(`UPDATE fraud_settings SET block_ip_enabled = false WHERE id = true`);
    await cleanupCommitted(pool, { users: [user.id], products: [] });
  }
});

test("AC-R1/R2 runtime: solicitud de reset es genérica y solo emite para cuenta real", async (t) => {
  if (!isHappyPathAvailable()) return t.skip("playnex_test no disponible");
  const pool = await testPool();
  const user = await insertUser(pool);
  const sent: string[] = [];
  const deps = {
    pool,
    captcha: { verify: async () => {} },
    emailPort: {
      send: async (message: { to: string }) => {
        sent.push(message.to);
        return { ok: true, providerMessageId: null } as const;
      },
    },
  };
  try {
    const existing = await requestPasswordReset(
      { email: user.email, turnstileToken: "fixture", ip: nextIp() },
      deps,
    );
    assert.equal(existing, undefined, "misma respuesta que el inexistente");

    const unknown = await requestPasswordReset(
      { email: `nadie-${randomUUID()}@test.local`, turnstileToken: "fixture", ip: nextIp() },
      deps,
    );
    assert.equal(unknown, undefined);

    assert.deepEqual(sent, [user.email], "solo la cuenta real recibe correo");
    const tokens = await pool.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM user_tokens WHERE user_id = $1 AND purpose = 'password_reset'`,
      [user.id],
    );
    assert.equal(tokens.rows[0].n, 1);
  } finally {
    await cleanupCommitted(pool, { users: [user.id], products: [] });
  }
});

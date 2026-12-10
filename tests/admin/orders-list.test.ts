/**
 * U5 — listado real de `/admin/pedidos` (AC-ORD-1, AC-SEC-1/6).
 * Nivel 3: PG real, cada test en una TX con ROLLBACK (nunca contamina la base).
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
import { listOrders } from "../../src/features/admin/application/list-orders.ts";
import type { AdminDeps } from "../../src/features/admin/data/admin-mutation.ts";
import { ERROR_HTTP_STATUS } from "../../src/lib/errors/codes.ts";
import type { SessionDTO } from "../../src/lib/session/types.ts";


/**
 * Fechas del fixture relativas a una base fija, nunca al reloj real ni a un año
 * lejano: sobre una BD compartida un "2030" deja de ser pasado cuando el reloj
 * se acerque y ordena por un futuro que ninguna regla de negocio contempla.
 */
const BASE_TS = Date.UTC(2024, 0, 1, 10, 0, 0);
function at(offset: number): string {
  return new Date(BASE_TS + offset * 60_000).toISOString();
}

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

type TestDeps = AdminDeps & { enterRequestScope: () => Promise<void> };

function depsFor(client: PoolClient, session: SessionDTO | null): TestDeps {
  return {
    getSession: async () => session,
    getIp: async () => "203.0.113.7",
    pool: { query: (text: string, params?: unknown[]) => client.query(text, params) } as AdminDeps["pool"],
    invalidate: () => {},
    securitySink: () => {},
    enterRequestScope: async () => {},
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

async function seedUser(c: PoolClient, anonymized = false): Promise<string> {
  const userId = randomUUID();
  await c.query(
    `INSERT INTO users (id, email, password_hash, role, anonymized_at)
     VALUES ($1, $2, 'x', 'customer', $3::timestamptz)`,
    [userId, `u-${userId}@test.local`, anonymized ? new Date().toISOString() : null],
  );
  return userId;
}

type SeedOrderInput = {
  status?: string;
  currency?: string;
  needsAttention?: boolean;
  createdAt?: string;
  userId?: string | null;
  email?: string;
};

async function seedOrder(c: PoolClient, input: SeedOrderInput = {}): Promise<{ id: string; email: string }> {
  const email = input.email ?? `g-${randomUUID().slice(0, 8)}@test.local`;
  const registered = input.userId != null;
  const order = await c.query<{ id: string }>(
    `INSERT INTO orders (
       guest_email, user_id, buyer_type, access_token_hash, status, needs_attention,
       currency, subtotal, discount_total, total, price_audience, fx_rate_to_bob, created_at
     ) VALUES ($1, $2, $3, $4, $5, $6, $7, 15, 0, 15, 'client', '6.960000', $8::timestamptz)
     RETURNING id`,
    [
      registered ? null : email,
      input.userId ?? null,
      registered ? "customer" : "guest",
      createHash("sha256").update(randomUUID()).digest(),
      input.status ?? "paid",
      input.needsAttention ?? false,
      input.currency ?? "BOB",
      input.createdAt ?? new Date().toISOString(),
    ],
  );
  return { id: order.rows[0].id, email };
}

test("lista pedidos de más nuevo a más viejo y enmascara al anonimizado", { skip: !available }, async () => {
  const pool = await testPool();
  await withTestTransaction(pool, async (c) => {
    const admin = await seedAdmin(c);
    const anonymized = await seedUser(c, true);
    // Fechas futuras: la base de test es compartida y acumula filas con `now()`.
    const older = await seedOrder(c, { createdAt: at(0) });
    const newer = await seedOrder(c, { createdAt: at(1) });
    const hidden = await seedOrder(c, { createdAt: at(2), userId: anonymized, email: "nadie@test.local" });

    // La base de test es compartida: se compara el orden relativo de lo sembrado acá.
    const result = await listOrders(depsFor(c, admin), { limit: 50 });
    assert.equal(result.ok, true);
    if (!result.ok) return;
    const mine = new Set([hidden.id, newer.id, older.id]);
    const ordered = result.data.items.map((item) => item.id).filter((id) => mine.has(id));
    assert.deepEqual(ordered, [hidden.id, newer.id, older.id]);
    assert.ok(result.data.total >= 3);
    const byId = new Map(result.data.items.map((item) => [item.id, item]));
    assert.match(byId.get(hidden.id)?.clientLabel ?? "", /^u•+@test\.local$/);
    assert.equal(byId.get(newer.id)?.clientLabel, newer.email);
  });
});

test("filtra por estado, moneda y needs_attention combinados", { skip: !available }, async () => {
  const pool = await testPool();
  await withTestTransaction(pool, async (c) => {
    const admin = await seedAdmin(c);
    const target = await seedOrder(c, { status: "fulfilling", currency: "USD", needsAttention: true });
    await seedOrder(c, { status: "fulfilling", currency: "BOB", needsAttention: true });
    await seedOrder(c, { status: "paid", currency: "USD", needsAttention: true });

    const result = await listOrders(depsFor(c, admin), {
      status: "fulfilling",
      currency: "USD",
      needsAttention: true,
    });
    assert.equal(result.ok, true);
    if (!result.ok) return;
    assert.deepEqual(result.data.items.map((item) => item.id), [target.id]);
  });
});

test("busca por email exacto en pedidos de invitado y de registrado", { skip: !available }, async () => {
  const pool = await testPool();
  await withTestTransaction(pool, async (c) => {
    const admin = await seedAdmin(c);
    const guestEmail = `g-${randomUUID().slice(0, 8)}@test.local`;
    const guest = await seedOrder(c, { email: guestEmail });
    const userId = await seedUser(c);
    const registered = await seedOrder(c, { userId });
    await seedOrder(c);

    const byGuest = await listOrders(depsFor(c, admin), { email: guestEmail });
    assert.equal(byGuest.ok, true);
    if (byGuest.ok) assert.deepEqual(byGuest.data.items.map((item) => item.id), [guest.id]);

    const userRow = await c.query<{ email: string }>(`SELECT email::text AS email FROM users WHERE id = $1`, [userId]);
    const byUser = await listOrders(depsFor(c, admin), { email: userRow.rows[0].email });
    assert.equal(byUser.ok, true);
    if (byUser.ok) assert.deepEqual(byUser.data.items.map((item) => item.id), [registered.id]);
  });
});

test("pagina por keyset sin repetir filas entre páginas", { skip: !available }, async () => {
  const pool = await testPool();
  await withTestTransaction(pool, async (c) => {
    const admin = await seedAdmin(c);
    const ids: string[] = [];
    for (const day of ["01", "02", "03"]) {
      ids.push((await seedOrder(c, { createdAt: at(10 + Number(day)) })).id);
    }
    const mine = new Set(ids);
    const seen: string[] = [];
    const seenIds = new Set<string>();
    let cursor: string | undefined;
    for (let page = 0; page < 60; page += 1) {
      const result = await listOrders(depsFor(c, admin), { limit: 2, cursor });
      assert.equal(result.ok, true);
      if (!result.ok) return;
      for (const item of result.data.items) {
        assert.ok(!seenIds.has(item.id), "una fila no puede repetirse entre páginas");
        seenIds.add(item.id);
        if (mine.has(item.id)) seen.push(item.id);
      }
      cursor = result.data.nextCursor ?? undefined;
      if (!cursor) break;
    }
    assert.deepEqual(seen, [...ids].reverse());
  });
});

test("sin sesión 401, rol no-admin 403 y filtro inválido 422", { skip: !available }, async () => {
  const pool = await testPool();
  await withTestTransaction(pool, async (c) => {
    const anonymous = await listOrders(depsFor(c, null));
    assert.equal(anonymous.ok, false);
    if (!anonymous.ok) {
      assert.equal(anonymous.error.code, "UNAUTHENTICATED");
      assert.equal(ERROR_HTTP_STATUS.UNAUTHENTICATED, 401);
    }

    const customer = await listOrders(depsFor(c, { userId: randomUUID(), role: "customer" }));
    assert.equal(customer.ok, false);
    if (!customer.ok) assert.equal(ERROR_HTTP_STATUS[customer.error.code as "FORBIDDEN"], 403);

    const admin = await seedAdmin(c);
    const invalid = await listOrders(depsFor(c, admin), { status: "otro" as never });
    assert.equal(invalid.ok, false);
    if (!invalid.ok) assert.equal(ERROR_HTTP_STATUS[invalid.error.code as "VALIDATION_FAILED"], 422);
  });
});

/**
 * T4 — listado real de `/admin/clientes` (AC-CLI-1/2/7/8).
 * Nivel 3: PG real, cada test en una TX con ROLLBACK.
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
import type { AdminDeps } from "../../src/features/admin/data/admin-mutation.ts";
import { listCustomers } from "../../src/features/admin/application/list-customers.ts";
import { ERROR_HTTP_STATUS } from "../../src/lib/errors/codes.ts";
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

function depsFor(client: PoolClient, session: SessionDTO | null): AdminDeps {
  return {
    getSession: async () => session,
    getIp: async () => "203.0.113.9",
    pool: { query: (text: string, params?: unknown[]) => client.query(text, params) } as AdminDeps["pool"],
    invalidate: () => {},
    securitySink: () => {},
  };
}

function customersFor(client: PoolClient, session: SessionDTO | null) {
  return (input: unknown = {}) =>
    listCustomers({ ...depsFor(client, session), enterRequestScope: async () => {} }, input);
}

async function seedAdmin(c: PoolClient): Promise<SessionDTO> {
  const userId = randomUUID();
  await c.query(`INSERT INTO users (id, email, password_hash, role) VALUES ($1, $2, 'x', 'admin')`, [
    userId,
    `admin-${userId}@test.local`,
  ]);
  return { userId, role: "admin" };
}

type SeedCustomer = {
  token: string;
  suffix: string;
  role?: "customer" | "reseller" | "admin";
  status?: "active" | "suspended";
  createdAt?: string;
  anonymized?: boolean;
  deleted?: boolean;
  fullName?: string | null;
  /** Requerido para `role: "reseller"` (`ck_reseller_authorized`). */
  authorizedBy?: string;
};

async function seedCustomer(c: PoolClient, input: SeedCustomer): Promise<string> {
  const id = randomUUID();
  await c.query(
    `INSERT INTO users (id, email, password_hash, full_name, role, status, created_at, anonymized_at, deleted_at,
                        reseller_authorized_by, reseller_authorized_at)
     VALUES ($1, $2, 'x', $3, $4, $5, COALESCE($6::timestamptz, now()), $7::timestamptz, $8::timestamptz,
             $9::uuid, CASE WHEN $9::uuid IS NULL THEN NULL ELSE now() END)`,
    [
      id,
      `cust-${input.token}-${input.suffix}@test.local`,
      input.fullName === undefined ? `Cliente ${input.token} ${input.suffix}` : input.fullName,
      input.role ?? "customer",
      input.status ?? "active",
      input.createdAt ?? null,
      input.anonymized ? new Date().toISOString() : null,
      input.deleted ? new Date().toISOString() : null,
      input.authorizedBy ?? null,
    ],
  );
  return id;
}

async function seedOrder(
  c: PoolClient,
  input: { userId: string; status: string; currency: "BOB" | "USD"; total: string },
): Promise<void> {
  await c.query(
    `INSERT INTO orders (public_code, user_id, buyer_type, status, currency, price_audience, fx_rate_to_bob, subtotal, total)
     VALUES ($1, $2, 'customer', $3, $4, 'client', '6.960000', $5, $5)`,
    [`PX-${randomUUID().slice(0, 8)}`, input.userId, input.status, input.currency, input.total],
  );
}

test("keyset pagina sin huecos ni duplicados y respeta created_at DESC, id ASC", { skip: !available }, async () => {
  const pool = await testPool();
  await withTestTransaction(pool, async (c) => {
    const admin = await seedAdmin(c);
    const token = randomUUID().slice(0, 8);
    const seeded = [
      await seedCustomer(c, { token, suffix: "a", createdAt: "2026-01-01 10:00:00+00" }),
      await seedCustomer(c, { token, suffix: "b", createdAt: "2026-01-02 10:00:00+00" }),
      await seedCustomer(c, { token, suffix: "c", createdAt: "2026-01-03 10:00:00+00" }),
      await seedCustomer(c, { token, suffix: "d", createdAt: "2026-01-04 10:00:00+00" }),
      await seedCustomer(c, { token, suffix: "e", createdAt: "2026-01-05 10:00:00+00" }),
    ];
    const customers = customersFor(c, admin);

    const seen: string[] = [];
    let cursor: string | undefined;
    for (let guard = 0; guard < 10; guard += 1) {
      const page = await customers({ q: token, limit: 2, cursor });
      assert.equal(page.ok, true);
      if (!page.ok) return;
      seen.push(...page.data.items.map((row) => row.id));
      assert.equal(page.data.total, seeded.length);
      if (!page.data.nextCursor) break;
      cursor = page.data.nextCursor;
    }
    assert.deepEqual([...seen].sort(), [...seeded].sort(), "sin huecos ni duplicados");
    assert.deepEqual(seen.slice(0, 2), [seeded[4], seeded[3]], "más nuevos primero");
  });
});

test("created_at empatado se desempata por id ASC y el cursor no repite la fila", { skip: !available }, async () => {
  const pool = await testPool();
  await withTestTransaction(pool, async (c) => {
    const admin = await seedAdmin(c);
    const token = randomUUID().slice(0, 8);
    const same = "2026-02-01 09:00:00+00";
    const ids = [
      await seedCustomer(c, { token, suffix: "a", createdAt: same }),
      await seedCustomer(c, { token, suffix: "b", createdAt: same }),
      await seedCustomer(c, { token, suffix: "c", createdAt: same }),
    ];
    const expected = [...ids].sort();

    const first = await customersFor(c, admin)({ q: token, limit: 2 });
    assert.equal(first.ok, true);
    if (!first.ok) return;
    assert.deepEqual(first.data.items.map((row) => row.id), expected.slice(0, 2));
    assert.ok(first.data.nextCursor);

    const second = await customersFor(c, admin)({ q: token, limit: 2, cursor: first.data.nextCursor });
    assert.equal(second.ok, true);
    if (!second.ok) return;
    assert.deepEqual(second.data.items.map((row) => row.id), expected.slice(2));
    assert.equal(second.data.nextCursor, null);
  });
});

test("filtros role/status y q literal se aplican en servidor", { skip: !available }, async () => {
  const pool = await testPool();
  await withTestTransaction(pool, async (c) => {
    const admin = await seedAdmin(c);
    const token = randomUUID().slice(0, 8);
    const activeCustomer = await seedCustomer(c, { token, suffix: "a" });
    const suspendedReseller = await seedCustomer(c, {
      token,
      suffix: "b",
      role: "reseller",
      status: "suspended",
      authorizedBy: admin.userId,
      fullName: `Comerciante ${token} 100%`,
    });
    const customers = customersFor(c, admin);

    const customersOnly = await customers({ q: token, role: "customer" });
    assert.equal(customersOnly.ok, true);
    if (!customersOnly.ok) return;
    assert.deepEqual(customersOnly.data.items.map((row) => row.id), [activeCustomer]);

    const suspended = await customers({ q: token, status: "suspended" });
    assert.equal(suspended.ok, true);
    if (!suspended.ok) return;
    assert.deepEqual(suspended.data.items.map((row) => row.id), [suspendedReseller]);

    // `%` es texto literal: el nombre contiene "100%" y la búsqueda exige el literal exacto.
    const literal = await customers({ q: `${token} 100%` });
    assert.equal(literal.ok, true);
    if (!literal.ok) return;
    assert.deepEqual(literal.data.items.map((row) => row.id), [suspendedReseller]);

    const wildcard = await customers({ q: "%" });
    assert.equal(wildcard.ok, true);
    if (!wildcard.ok) return;
    assert.ok(
      !wildcard.data.items.some((row) => row.id === activeCustomer),
      "un % no es comodín: no debe devolver filas sin % en nombre/email",
    );
  });
});

test("anonimizados van enmascarados; borrados no se listan; sin phone/password", { skip: !available }, async () => {
  const pool = await testPool();
  await withTestTransaction(pool, async (c) => {
    const admin = await seedAdmin(c);
    const token = randomUUID().slice(0, 8);
    const anonymized = await seedCustomer(c, { token, suffix: "anon", anonymized: true, fullName: null });
    await seedCustomer(c, { token, suffix: "gone", deleted: true });
    const customers = customersFor(c, admin);

    const page = await customers({ q: token });
    assert.equal(page.ok, true);
    if (!page.ok) return;
    assert.deepEqual(page.data.items.map((row) => row.id), [anonymized], "el borrado no se lista");
    const row = page.data.items[0];
    assert.ok(row);
    assert.equal(row.anonymized, true);
    assert.equal(row.name, null);
    assert.match(row.email, /^c[•]+@test\.local$/, "email enmascarado");
    assert.ok(!("phone" in row) && !("password_hash" in row) && !("passwordHash" in row));
  });
});

test("gasto por moneda: solo paid|fulfilling|completed y sin convertir (AC-CLI-8)", { skip: !available }, async () => {
  const pool = await testPool();
  await withTestTransaction(pool, async (c) => {
    const admin = await seedAdmin(c);
    const token = randomUUID().slice(0, 8);
    const spender = await seedCustomer(c, { token, suffix: "spend" });
    const idle = await seedCustomer(c, { token, suffix: "idle" });
    await seedOrder(c, { userId: spender, status: "paid", currency: "BOB", total: "100.00" });
    await seedOrder(c, { userId: spender, status: "completed", currency: "BOB", total: "50.50" });
    await seedOrder(c, { userId: spender, status: "fulfilling", currency: "USD", total: "30.00" });
    await seedOrder(c, { userId: spender, status: "cancelled", currency: "BOB", total: "999.00" });
    await seedOrder(c, { userId: spender, status: "pending_payment", currency: "USD", total: "999.00" });
    await seedOrder(c, { userId: spender, status: "expired", currency: "BOB", total: "999.00" });

    const page = await customersFor(c, admin)({ q: token });
    assert.equal(page.ok, true);
    if (!page.ok) return;
    const byId = new Map(page.data.items.map((row) => [row.id, row]));
    assert.deepEqual(
      { bob: byId.get(spender)?.spentBob, usd: byId.get(spender)?.spentUsd },
      { bob: "150.50", usd: "30.00" },
    );
    assert.deepEqual(
      { bob: byId.get(idle)?.spentBob, usd: byId.get(idle)?.spentUsd },
      { bob: "0.00", usd: "0.00" },
    );
  });
});

test("saldo de billetera por LEFT JOIN: 0.00 sin fila y 2 decimales con saldo", { skip: !available }, async () => {
  const pool = await testPool();
  await withTestTransaction(pool, async (c) => {
    const admin = await seedAdmin(c);
    const token = randomUUID().slice(0, 8);
    const withWallet = await seedCustomer(c, { token, suffix: "wallet" });
    const withoutWallet = await seedCustomer(c, { token, suffix: "nowallet" });
    await c.query(`INSERT INTO wallets (user_id, balance_usd) VALUES ($1, $2::numeric)`, [withWallet, "42.5"]);

    const page = await customersFor(c, admin)({ q: token });
    assert.equal(page.ok, true);
    if (!page.ok) return;
    const byId = new Map(page.data.items.map((row) => [row.id, row]));
    assert.equal(byId.get(withWallet)?.walletBalanceUsd, "42.50");
    assert.equal(byId.get(withoutWallet)?.walletBalanceUsd, "0.00");
    assert.ok(!("balance" in (byId.get(withWallet) ?? {})));
  });
});

test("exige admin, valida cursor/limite y rechaza campos extra", { skip: !available }, async () => {
  const pool = await testPool();
  await withTestTransaction(pool, async (c) => {
    const anonymous = await customersFor(c, null)({});
    assert.equal(anonymous.ok, false);
    if (!anonymous.ok) assert.equal(anonymous.error.code, "UNAUTHENTICATED");

    const customer = await customersFor(c, { userId: randomUUID(), role: "customer" })({});
    assert.equal(customer.ok, false);
    if (!customer.ok) assert.equal(ERROR_HTTP_STATUS[customer.error.code as "FORBIDDEN"], 403);

    const admin = await seedAdmin(c);
    const customers = customersFor(c, admin);
    const badCursor = await customers({ cursor: "no-es-un-cursor" });
    assert.equal(badCursor.ok, false);
    if (!badCursor.ok) assert.equal(ERROR_HTTP_STATUS[badCursor.error.code as "VALIDATION_FAILED"], 422);

    const badRole = await customers({ role: "owner" });
    assert.equal(badRole.ok, false);
    if (!badRole.ok) assert.equal(badRole.error.code, "VALIDATION_FAILED");

    const tooBig = await customers({ limit: 51 });
    assert.equal(tooBig.ok, false);
    if (!tooBig.ok) assert.equal(tooBig.error.code, "VALIDATION_FAILED");

    const extra = await customers({ password_hash: "x" });
    assert.equal(extra.ok, false);
    if (!extra.ok) assert.equal(extra.error.code, "VALIDATION_FAILED");
  });
});

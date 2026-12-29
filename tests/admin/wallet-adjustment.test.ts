/**
 * T1 — ajuste manual de billetera desde `/admin/clientes` (S1-S4).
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
import { adjustCustomerWallet } from "../../src/features/admin/application/adjust-customer-wallet.ts";
import type { AdminDeps } from "../../src/features/admin/data/admin-mutation.ts";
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

/** Savepoints dentro de la TX del test: los ROLLBACK internos no cierran la TX externa. */
function savepointPool(c: PoolClient): AdminDeps["pool"] {
  const wrapper = {
    query: (text: string, params?: unknown[]) => {
      if (text === "BEGIN") return c.query("SAVEPOINT wallet_adjust");
      if (text === "COMMIT") return c.query("RELEASE SAVEPOINT wallet_adjust");
      if (text === "ROLLBACK") return c.query("ROLLBACK TO SAVEPOINT wallet_adjust");
      return c.query(text, params);
    },
    release: () => {},
  };
  return {
    connect: async () => wrapper,
    query: (text: string, params?: unknown[]) => c.query(text, params),
  } as unknown as AdminDeps["pool"];
}

function depsFor(client: PoolClient, session: SessionDTO | null): AdminDeps {
  return {
    getSession: async () => session,
    getIp: async () => "203.0.113.13",
    pool: savepointPool(client),
    invalidate: () => {},
    securitySink: () => {},
  };
}

async function seedAdmin(c: PoolClient): Promise<SessionDTO> {
  const userId = randomUUID();
  await c.query(`INSERT INTO users (id, email, password_hash, role) VALUES ($1, $2, 'x', 'admin')`, [
    userId,
    `wallet-admin-${userId}@test.local`,
  ]);
  return { userId, role: "admin" };
}

type SeedUser = {
  role?: "customer" | "reseller" | "admin";
  status?: "active" | "suspended";
  anonymized?: boolean;
  deleted?: boolean;
  walletBalance?: string;
};

async function seedUser(c: PoolClient, input: SeedUser = {}): Promise<string> {
  const id = randomUUID();
  await c.query(
    `INSERT INTO users (id, email, password_hash, full_name, role, status, anonymized_at, deleted_at)
     VALUES ($1, $2, 'x', 'Cliente Billetera', $3, $4, $5::timestamptz, $6::timestamptz)`,
    [
      id,
      `wallet-user-${id}@test.local`,
      input.role ?? "customer",
      input.status ?? "active",
      input.anonymized ? new Date().toISOString() : null,
      input.deleted ? new Date().toISOString() : null,
    ],
  );
  if (input.walletBalance !== undefined) {
    await c.query(`INSERT INTO wallets (user_id, balance_usd) VALUES ($1, $2::numeric)`, [
      id,
      input.walletBalance,
    ]);
  }
  return id;
}

function inputFor(userId: string, overrides: Record<string, unknown> = {}) {
  return {
    userId,
    direction: "credit",
    amountUsd: "25.50",
    note: "Ajuste de prueba",
    idempotencyKey: randomUUID(),
    ...overrides,
  };
}

async function walletBalance(c: PoolClient, userId: string): Promise<string | null> {
  const result = await c.query<{ balance: string }>(
    `SELECT balance_usd::numeric(14,2)::text AS balance FROM wallets WHERE user_id = $1`,
    [userId],
  );
  return result.rows[0]?.balance ?? null;
}

async function ledgerRows(c: PoolClient, userId: string) {
  const result = await c.query<{
    id: string;
    entry_type: string;
    amount: string;
    balance_after: string;
    idempotency_key: string;
    note: string | null;
    created_by: string | null;
  }>(
    `SELECT id::text AS id, entry_type, amount_usd::numeric(14,2)::text AS amount,
            balance_after_usd::numeric(14,2)::text AS balance_after,
            idempotency_key, note, created_by::text AS created_by
       FROM wallet_ledger
      WHERE user_id = $1
      ORDER BY id`,
    [userId],
  );
  return result.rows;
}

async function auditRows(c: PoolClient, userId: string) {
  const result = await c.query<{
    action: string;
    actor_user_id: string | null;
    entity_type: string;
    entity_id: string | null;
    before: unknown;
    after: unknown;
  }>(
    `SELECT action, actor_user_id::text AS actor_user_id, entity_type, entity_id, before, after
       FROM audit_log
      WHERE entity_type = 'wallet' AND entity_id = $1
      ORDER BY id`,
    [userId],
  );
  return result.rows;
}

test("acreditar: crea wallet, aplica saldo, registra ledger y auditoría (S1-S2)", { skip: !available }, async () => {
  const pool = await testPool();
  await withTestTransaction(pool, async (c) => {
    const admin = await seedAdmin(c);
    const target = await seedUser(c);
    const key = randomUUID();
    const result = await adjustCustomerWallet(depsFor(c, admin), {
      userId: target,
      direction: "credit",
      amountUsd: "25.5",
      note: "  Ajuste manual  ",
      idempotencyKey: key,
    });
    assert.equal(result.ok, true);
    if (!result.ok) return;
    assert.equal(result.data.userId, target);
    assert.equal(result.data.balanceBeforeUsd, "0.00");
    assert.equal(result.data.balanceAfterUsd, "25.50");
    assert.match(result.data.ledgerId, /^\d+$/);

    assert.equal(await walletBalance(c, target), "25.50");
    const ledger = await ledgerRows(c, target);
    assert.equal(ledger.length, 1);
    assert.deepEqual(
      {
        entry_type: ledger[0]?.entry_type,
        amount: ledger[0]?.amount,
        balance_after: ledger[0]?.balance_after,
        idempotency_key: ledger[0]?.idempotency_key,
        note: ledger[0]?.note,
        created_by: ledger[0]?.created_by,
      },
      {
        entry_type: "admin_adjustment",
        amount: "25.50",
        balance_after: "25.50",
        idempotency_key: `admin_adjustment:${target}:${key}`,
        note: "Ajuste manual",
        created_by: admin.userId,
      },
    );

    const audit = await auditRows(c, target);
    assert.equal(audit.length, 1);
    assert.equal(audit[0]?.action, "admin.wallet.adjust");
    assert.equal(audit[0]?.actor_user_id, admin.userId);
    assert.equal(audit[0]?.entity_type, "wallet");
    assert.equal(audit[0]?.entity_id, target);
    assert.deepEqual(audit[0]?.before, { balance_usd: "0.00" });
    assert.deepEqual(audit[0]?.after, {
      balance_usd: "25.50",
      ledger_id: result.data.ledgerId,
      direction: "credit",
      amount_usd: "25.50",
    });
  });
});

test("debitar: descuenta del saldo existente y registra monto negativo", { skip: !available }, async () => {
  const pool = await testPool();
  await withTestTransaction(pool, async (c) => {
    const admin = await seedAdmin(c);
    const target = await seedUser(c, { walletBalance: "100.00" });
    const result = await adjustCustomerWallet(depsFor(c, admin), {
      userId: target,
      direction: "debit",
      amountUsd: "40.25",
      note: "Corrección de saldo",
      idempotencyKey: randomUUID(),
    });
    assert.equal(result.ok, true);
    if (!result.ok) return;
    assert.equal(result.data.balanceBeforeUsd, "100.00");
    assert.equal(result.data.balanceAfterUsd, "59.75");
    assert.equal(await walletBalance(c, target), "59.75");
    const ledger = await ledgerRows(c, target);
    assert.equal(ledger.length, 1);
    assert.equal(ledger[0]?.entry_type, "admin_adjustment");
    assert.equal(ledger[0]?.amount, "-40.25");
    assert.equal(ledger[0]?.balance_after, "59.75");
  });
});

test("débito que dejaría saldo negativo se rechaza sin escrituras (S2)", { skip: !available }, async () => {
  const pool = await testPool();
  await withTestTransaction(pool, async (c) => {
    const admin = await seedAdmin(c);
    const target = await seedUser(c, { walletBalance: "10.00" });
    const result = await adjustCustomerWallet(depsFor(c, admin), {
      userId: target,
      direction: "debit",
      amountUsd: "10.01",
      note: "Intento de sobregiro",
      idempotencyKey: randomUUID(),
    });
    assert.equal(result.ok, false);
    if (!result.ok) {
      assert.equal(result.error.code, "INSUFFICIENT_WALLET");
      assert.equal(ERROR_HTTP_STATUS[result.error.code], 409);
    }
    assert.equal(await walletBalance(c, target), "10.00");
    assert.equal((await ledgerRows(c, target)).length, 0);
    assert.equal((await auditRows(c, target)).length, 0);
  });
});

test("débito sin fila de wallet se rechaza y revierte la creación de wallet", { skip: !available }, async () => {
  const pool = await testPool();
  await withTestTransaction(pool, async (c) => {
    const admin = await seedAdmin(c);
    const target = await seedUser(c);
    const result = await adjustCustomerWallet(depsFor(c, admin), {
      userId: target,
      direction: "debit",
      amountUsd: "1.00",
      note: "Débito sin saldo",
      idempotencyKey: randomUUID(),
    });
    assert.equal(result.ok, false);
    if (!result.ok) assert.equal(result.error.code, "INSUFFICIENT_WALLET");
    assert.equal(await walletBalance(c, target), null);
    assert.equal((await ledgerRows(c, target)).length, 0);
    assert.equal((await auditRows(c, target)).length, 0);
  });
});

test("idempotencia: mismo key y payload devuelve el resultado previo sin duplicar ledger", { skip: !available }, async () => {
  const pool = await testPool();
  await withTestTransaction(pool, async (c) => {
    const admin = await seedAdmin(c);
    const target = await seedUser(c);
    const deps = depsFor(c, admin);
    const key = randomUUID();
    const payload = {
      userId: target,
      direction: "credit" as const,
      amountUsd: "15.00",
      note: "Carga inicial",
      idempotencyKey: key,
    };
    const first = await adjustCustomerWallet(deps, payload);
    assert.equal(first.ok, true);
    if (!first.ok) return;

    const retry = await adjustCustomerWallet(deps, payload);
    assert.equal(retry.ok, true);
    if (!retry.ok) return;
    assert.deepEqual(retry.data, first.data);
    assert.equal(await walletBalance(c, target), "15.00");
    assert.equal((await ledgerRows(c, target)).length, 1);

    const conflict = await adjustCustomerWallet(deps, { ...payload, amountUsd: "16.00" });
    assert.equal(conflict.ok, false);
    if (!conflict.ok) {
      assert.equal(conflict.error.code, "IDEMPOTENCY_CONFLICT");
      assert.equal(ERROR_HTTP_STATUS[conflict.error.code], 409);
    }
    assert.equal(await walletBalance(c, target), "15.00");
    assert.equal((await ledgerRows(c, target)).length, 1);
  });
});

test("guardas: no admin, self, admin, anonimizado, borrado e inexistente (S2)", { skip: !available }, async () => {
  const pool = await testPool();
  await withTestTransaction(pool, async (c) => {
    const admin = await seedAdmin(c);
    const target = await seedUser(c);

    const anonymous = await adjustCustomerWallet(depsFor(c, null), inputFor(target));
    assert.equal(anonymous.ok, false);
    if (!anonymous.ok) assert.equal(anonymous.error.code, "UNAUTHENTICATED");

    const customer = await adjustCustomerWallet(
      depsFor(c, { userId: target, role: "customer" }),
      inputFor(target),
    );
    assert.equal(customer.ok, false);
    if (!customer.ok) assert.equal(customer.error.code, "FORBIDDEN");

    const adminDeps = depsFor(c, admin);
    const otherAdmin = await seedUser(c, { role: "admin" });
    const anonymized = await seedUser(c, { anonymized: true });
    const deleted = await seedUser(c, { deleted: true });
    const cases: Array<{ userId: string; code: string; status: number }> = [
      { userId: admin.userId, code: "USER_ACTION_NOT_ALLOWED", status: 403 },
      { userId: otherAdmin, code: "USER_ACTION_NOT_ALLOWED", status: 403 },
      { userId: anonymized, code: "USER_ACTION_NOT_ALLOWED", status: 403 },
      { userId: deleted, code: "USER_ACTION_NOT_ALLOWED", status: 403 },
      { userId: randomUUID(), code: "USER_NOT_FOUND", status: 404 },
    ];
    for (const entry of cases) {
      const result = await adjustCustomerWallet(adminDeps, inputFor(entry.userId));
      assert.equal(result.ok, false, entry.code);
      if (!result.ok) {
        assert.equal(result.error.code, entry.code);
        assert.equal(ERROR_HTTP_STATUS[result.error.code], entry.status);
      }
    }
    assert.equal((await ledgerRows(c, target)).length, 0);
  });
});

test("validación estricta: monto, nota, uuid y campos extra", { skip: !available }, async () => {
  const pool = await testPool();
  await withTestTransaction(pool, async (c) => {
    const admin = await seedAdmin(c);
    const target = await seedUser(c);
    const deps = depsFor(c, admin);
    const invalidInputs: Array<Record<string, unknown>> = [
      inputFor(target, { amountUsd: "0" }),
      inputFor(target, { amountUsd: "0.00" }),
      inputFor(target, { amountUsd: "10.123" }),
      inputFor(target, { amountUsd: "1000000.00" }),
      inputFor(target, { amountUsd: "-5.00" }),
      inputFor(target, { note: "   " }),
      inputFor(target, { note: "x".repeat(201) }),
      inputFor(target, { idempotencyKey: "no-uuid" }),
      inputFor(target, { direction: "refund" }),
      inputFor(target, { created_by: admin.userId }),
      inputFor(target, { balance: "999.00" }),
      Object.fromEntries(Object.entries(inputFor(target)).map(([k, v]) => [k === "amountUsd" ? "amount" : k, v])),
    ];
    for (const input of invalidInputs) {
      const result = await adjustCustomerWallet(deps, input);
      assert.equal(result.ok, false, JSON.stringify(input));
      if (!result.ok) assert.equal(result.error.code, "VALIDATION_FAILED");
    }
    assert.equal(await walletBalance(c, target), null);
    assert.equal((await ledgerRows(c, target)).length, 0);
  });
});

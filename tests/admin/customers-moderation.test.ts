/**
 * T6 — moderación de clientes (AC-CLI-3..7, spec §7.2).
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
import { setCustomerReseller } from "../../src/features/admin/application/set-customer-reseller.ts";
import { setCustomerStatus } from "../../src/features/admin/application/set-customer-status.ts";
import type { AdminDeps } from "../../src/features/admin/data/admin-mutation.ts";
import type { CatalogInvalidationKind } from "../../src/lib/cache/catalog-tags.ts";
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

type Deps = { deps: AdminDeps; invalidated: CatalogInvalidationKind[] };

/** `pool` con BEGIN/COMMIT/ROLLBACK → savepoints dentro de la TX del test. */
function savepointPool(c: PoolClient): AdminDeps["pool"] {
  const wrapper = {
    query: (text: string, params?: unknown[]) => {
      if (text === "BEGIN") return c.query("SAVEPOINT moderation");
      if (text === "COMMIT") return c.query("RELEASE SAVEPOINT moderation");
      if (text === "ROLLBACK") return c.query("ROLLBACK TO SAVEPOINT moderation");
      return c.query(text, params);
    },
    release: () => {},
  };
  return {
    connect: async () => wrapper,
    query: (text: string, params?: unknown[]) => c.query(text, params),
  } as unknown as AdminDeps["pool"];
}

function depsFor(client: PoolClient, session: SessionDTO | null): Deps {
  const invalidated: CatalogInvalidationKind[] = [];
  return {
    invalidated,
    deps: {
      getSession: async () => session,
      getIp: async () => "203.0.113.11",
      pool: savepointPool(client),
      invalidate: (kind) => invalidated.push(kind),
      securitySink: () => {},
    },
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

type SeedUser = {
  role?: "customer" | "reseller" | "admin";
  status?: "active" | "suspended";
  anonymized?: boolean;
  deleted?: boolean;
  authorizedBy?: string;
};

async function seedUser(c: PoolClient, input: SeedUser = {}): Promise<string> {
  const id = randomUUID();
  await c.query(
    `INSERT INTO users (id, email, password_hash, full_name, role, status, anonymized_at, deleted_at,
                        reseller_authorized_by, reseller_authorized_at)
     VALUES ($1, $2, 'x', 'Persona Test', $3, $4, $5::timestamptz, $6::timestamptz,
             $7::uuid, CASE WHEN $7::uuid IS NULL THEN NULL ELSE now() END)`,
    [
      id,
      `mod-${id}@test.local`,
      input.role ?? "customer",
      input.status ?? "active",
      input.anonymized ? new Date().toISOString() : null,
      input.deleted ? new Date().toISOString() : null,
      input.authorizedBy ?? null,
    ],
  );
  return id;
}

async function seedSession(c: PoolClient, userId: string): Promise<string> {
  const id = randomUUID();
  await c.query(
    `INSERT INTO sessions (id, user_id, token_hash, expires_at) VALUES ($1, $2, $3, now() + interval '1 day')`,
    [id, userId, randomUUID().replace(/-/g, "")],
  );
  return id;
}

async function sessionRevoked(c: PoolClient, sessionId: string): Promise<boolean> {
  const res = await c.query<{ revoked: boolean }>(`SELECT revoked_at IS NOT NULL AS revoked FROM sessions WHERE id = $1`, [
    sessionId,
  ]);
  return res.rows[0]?.revoked ?? false;
}

async function auditRows(c: PoolClient, userId: string) {
  const res = await c.query<{ action: string; before: unknown; after: unknown }>(
    `SELECT action, before, after FROM audit_log WHERE entity_type = 'user' AND entity_id = $1 ORDER BY id`,
    [userId],
  );
  return res.rows;
}

test("suspender: estado, sesiones revocadas y audit sin PII (AC-CLI-3/4/7)", { skip: !available }, async () => {
  const pool = await testPool();
  await withTestTransaction(pool, async (c) => {
    const admin = await seedAdmin(c);
    const target = await seedUser(c);
    const sessionId = await seedSession(c, target);
    const { deps } = depsFor(c, admin);

    const result = await setCustomerStatus(deps, { userId: target, status: "suspended" });
    assert.equal(result.ok, true);
    if (!result.ok) return;
    assert.deepEqual(result.data, {
      userId: target,
      role: "customer",
      status: "suspended",
      resellerAuthorizedAt: null,
    });
    assert.equal(await sessionRevoked(c, sessionId), true, "suspender cierra las sesiones en la misma TX");

    const rows = await auditRows(c, target);
    assert.equal(rows.length, 1);
    assert.equal(rows[0]?.action, "admin.user.suspend");
    for (const state of [rows[0]?.before, rows[0]?.after]) {
      assert.deepEqual(Object.keys(state as object).sort(), ["reseller_authorized_at", "role", "status"]);
      const json = JSON.stringify(state);
      assert.ok(!json.includes("@test.local"), "el audit no guarda email");
      assert.ok(!json.includes("Persona Test"), "el audit no guarda nombre");
    }
  });
});

test("reactivar solo desde suspended y sin restaurar sesiones", { skip: !available }, async () => {
  const pool = await testPool();
  await withTestTransaction(pool, async (c) => {
    const admin = await seedAdmin(c);
    const target = await seedUser(c, { status: "suspended" });
    const { deps } = depsFor(c, admin);

    const result = await setCustomerStatus(deps, { userId: target, status: "active" });
    assert.equal(result.ok, true);
    if (result.ok) assert.equal(result.data.status, "active");
    const sessions = await c.query<{ count: number }>(`SELECT count(*)::int AS count FROM sessions WHERE user_id = $1`, [
      target,
    ]);
    assert.equal(sessions.rows[0]?.count, 0, "reactivar no crea sesiones");

    const again = await setCustomerStatus(deps, { userId: target, status: "active" });
    assert.equal(again.ok, false);
    if (!again.ok) assert.equal(again.error.code, "USER_ACTION_NOT_ALLOWED");
    assert.equal((await auditRows(c, target)).length, 1, "la segunda llamada no escribe audit");
  });
});

test("guardas: self, admin, anonimizado, borrado, inexistente y estado inválido", { skip: !available }, async () => {
  const pool = await testPool();
  await withTestTransaction(pool, async (c) => {
    const admin = await seedAdmin(c);
    const otherAdmin = await seedUser(c, { role: "admin" });
    const anonymized = await seedUser(c, { anonymized: true });
    const deleted = await seedUser(c, { deleted: true });
    const { deps } = depsFor(c, admin);

    const cases: Array<{ input: unknown; code: string; status: number }> = [
      { input: { userId: admin.userId, status: "suspended" }, code: "USER_ACTION_NOT_ALLOWED", status: 403 },
      { input: { userId: otherAdmin, status: "suspended" }, code: "USER_ACTION_NOT_ALLOWED", status: 403 },
      { input: { userId: anonymized, status: "suspended" }, code: "USER_ACTION_NOT_ALLOWED", status: 403 },
      { input: { userId: deleted, status: "suspended" }, code: "USER_ACTION_NOT_ALLOWED", status: 403 },
      { input: { userId: randomUUID(), status: "suspended" }, code: "USER_NOT_FOUND", status: 404 },
    ];
    for (const entry of cases) {
      const result = await setCustomerStatus(deps, entry.input);
      assert.equal(result.ok, false, JSON.stringify(entry.code));
      if (!result.ok) {
        assert.equal(result.error.code, entry.code);
        assert.equal(ERROR_HTTP_STATUS[result.error.code], entry.status);
      }
    }

    const active = await seedUser(c);
    const same = await setCustomerStatus(deps, { userId: active, status: "active" });
    assert.equal(same.ok, false);
    if (!same.ok) assert.equal(same.error.code, "USER_ACTION_NOT_ALLOWED");
  });
});

test("revendedor: autorizar/revocar con constraints, sesiones e invalidación de precio", { skip: !available }, async () => {
  const pool = await testPool();
  await withTestTransaction(pool, async (c) => {
    const admin = await seedAdmin(c);
    const target = await seedUser(c);
    const sessionId = await seedSession(c, target);
    const { deps, invalidated } = depsFor(c, admin);

    const granted = await setCustomerReseller(deps, { userId: target, reseller: true });
    assert.equal(granted.ok, true);
    if (!granted.ok) return;
    assert.equal(granted.data.role, "reseller");
    assert.ok(granted.data.resellerAuthorizedAt, "queda la fecha de autorización");
    const row = await c.query<{ by: string | null }>(
      `SELECT reseller_authorized_by::text AS by FROM users WHERE id = $1`,
      [target],
    );
    assert.equal(row.rows[0]?.by, admin.userId);
    assert.equal(await sessionRevoked(c, sessionId), true, "autorizar también cierra la sesión");

    const revoked = await setCustomerReseller(deps, { userId: target, reseller: false });
    assert.equal(revoked.ok, true);
    if (!revoked.ok) return;
    assert.equal(revoked.data.role, "customer");
    assert.equal(revoked.data.resellerAuthorizedAt, null);

    assert.deepEqual(invalidated, ["price", "price"], "cada cambio de rol invalida catalog:price");
    const actions = (await auditRows(c, target)).map((entry) => entry.action);
    assert.deepEqual(actions, ["admin.user.reseller_authorize", "admin.user.reseller_revoke"]);

    // Estado inesperado tras revocar: volver a revocar ⇒ 409.
    const again = await setCustomerReseller(deps, { userId: target, reseller: false });
    assert.equal(again.ok, false);
    if (!again.ok) assert.equal(again.error.code, "RESELLER_STATE_INVALID");
  });
});

test("revendedor: no se autoriza a suspendido, admin, self ni anonimizado", { skip: !available }, async () => {
  const pool = await testPool();
  await withTestTransaction(pool, async (c) => {
    const admin = await seedAdmin(c);
    const suspended = await seedUser(c, { status: "suspended" });
    const otherAdmin = await seedUser(c, { role: "admin" });
    const anonymized = await seedUser(c, { anonymized: true });
    const { deps } = depsFor(c, admin);

    const suspendedResult = await setCustomerReseller(deps, { userId: suspended, reseller: true });
    assert.equal(suspendedResult.ok, false);
    if (!suspendedResult.ok) assert.equal(suspendedResult.error.code, "RESELLER_STATE_INVALID");

    for (const userId of [otherAdmin, anonymized, admin.userId]) {
      const result = await setCustomerReseller(deps, { userId, reseller: true });
      assert.equal(result.ok, false);
      if (!result.ok) assert.equal(result.error.code, "USER_ACTION_NOT_ALLOWED");
    }
  });
});

test("authz, validación y rate limit por admin", { skip: !available }, async () => {
  const pool = await testPool();
  await withTestTransaction(pool, async (c) => {
    const anonymous = await setCustomerStatus(depsFor(c, null).deps, { userId: randomUUID(), status: "suspended" });
    assert.equal(anonymous.ok, false);
    if (!anonymous.ok) assert.equal(anonymous.error.code, "UNAUTHENTICATED");

    const customer = await setCustomerStatus(depsFor(c, { userId: randomUUID(), role: "customer" }).deps, {
      userId: randomUUID(),
      status: "suspended",
    });
    assert.equal(customer.ok, false);
    if (!customer.ok) assert.equal(customer.error.code, "FORBIDDEN");

    const admin = await seedAdmin(c);
    const { deps } = depsFor(c, admin);
    const invalid = await setCustomerReseller(deps, { userId: "no-uuid", reseller: true });
    assert.equal(invalid.ok, false);
    if (!invalid.ok) assert.equal(invalid.error.code, "VALIDATION_FAILED");

    // 30 mutaciones/min por admin: la 31.ª se corta antes de tocar la BD.
    const rateAdmin = await seedAdmin(c);
    const rateDeps = depsFor(c, rateAdmin).deps;
    const missing = randomUUID();
    for (let attempt = 0; attempt < 30; attempt += 1) {
      const result = await setCustomerStatus(rateDeps, { userId: missing, status: "suspended" });
      assert.equal(result.ok, false);
      if (!result.ok) assert.equal(result.error.code, "USER_NOT_FOUND");
    }
    const limited = await setCustomerStatus(rateDeps, { userId: missing, status: "suspended" });
    assert.equal(limited.ok, false);
    if (!limited.ok) assert.equal(limited.error.code, "RATE_LIMITED");
  });
});

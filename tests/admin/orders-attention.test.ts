/**
 * U5 — despeje de `needs_attention` (AC-ORD-3/4, AC-SEC-6): idempotente, con
 * motivo en `audit_log` y sin cambiar el estado del pedido. PG real, TX + ROLLBACK.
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
import { clearOrderAttention } from "../../src/features/admin/application/clear-order-attention.ts";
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

/** `pool` con BEGIN/COMMIT/ROLLBACK → savepoints dentro de la TX del test. */
function savepointPool(c: PoolClient): AdminDeps["pool"] {
  const wrapper = {
    query: (text: string, params?: unknown[]) => {
      if (text === "BEGIN") return c.query("SAVEPOINT att");
      if (text === "COMMIT") return c.query("RELEASE SAVEPOINT att");
      if (text === "ROLLBACK") return c.query("ROLLBACK TO SAVEPOINT att");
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
    getIp: async () => "203.0.113.9",
    pool: savepointPool(client),
    invalidate: () => {},
    securitySink: () => {},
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

async function seedOrder(c: PoolClient, needsAttention = true): Promise<{ id: string; email: string }> {
  const email = `g-${randomUUID().slice(0, 8)}@test.local`;
  const order = await c.query<{ id: string }>(
    `INSERT INTO orders (guest_email, buyer_type, access_token_hash, status, needs_attention, currency,
                         subtotal, discount_total, total, price_audience, fx_rate_to_bob)
     VALUES ($1, 'guest', $2, 'pending_payment', $3, 'BOB', 10, 0, 10, 'client', '6.960000') RETURNING id`,
    [email, createHash("sha256").update(randomUUID()).digest(), needsAttention],
  );
  return { id: order.rows[0].id, email };
}

test("despeja needs_attention una vez y deja el motivo en audit_log sin email", { skip: !available }, async () => {
  const pool = await testPool();
  await withTestTransaction(pool, async (c) => {
    const admin = await seedAdmin(c);
    const order = await seedOrder(c);
    const result = await clearOrderAttention(depsFor(c, admin), {
      orderId: order.id,
      reason: "cliente confirmó por WhatsApp",
    });
    assert.equal(result.ok, true);
    if (!result.ok) return;
    assert.deepEqual(result.data, { id: order.id, cleared: true });

    const row = await c.query<{ needs_attention: boolean; status: string }>(
      `SELECT needs_attention, status FROM orders WHERE id = $1`,
      [order.id],
    );
    assert.equal(row.rows[0].needs_attention, false);
    assert.equal(row.rows[0].status, "pending_payment", "el despeje no cambia el estado (AC-ORD-4)");

    const audit = await c.query<{ action: string; after: Record<string, unknown> }>(
      `SELECT action, after FROM audit_log WHERE entity_id = $1 AND action = 'order.attention.clear'`,
      [order.id],
    );
    assert.equal(audit.rows.length, 1);
    assert.equal(audit.rows[0].after.reason, "cliente confirmó por WhatsApp");
    assert.doesNotMatch(JSON.stringify(audit.rows[0].after), /@test\.local/);
  });
});

test("segundo despeje es idempotente (cleared:false, sin segundo cambio)", { skip: !available }, async () => {
  const pool = await testPool();
  await withTestTransaction(pool, async (c) => {
    const admin = await seedAdmin(c);
    const order = await seedOrder(c);
    await clearOrderAttention(depsFor(c, admin), { orderId: order.id, reason: "primero" });
    const again = await clearOrderAttention(depsFor(c, admin), { orderId: order.id, reason: "segundo" });
    assert.equal(again.ok, true);
    if (!again.ok) return;
    assert.equal(again.data.cleared, false);
    // AC-ORD-3: el no-op no es error. Solo el cambio real deja `before` en el audit.
    const changes = await c.query<{ count: number }>(
      `SELECT count(*)::int AS count FROM audit_log
        WHERE entity_id = $1 AND action = 'order.attention.clear' AND before IS NOT NULL`,
      [order.id],
    );
    assert.equal(changes.rows[0].count, 1);
  });
});

test("pedido inexistente 404, motivo vacío o campo extra 422, sin sesión 401, cliente 403", { skip: !available }, async () => {
  const pool = await testPool();
  await withTestTransaction(pool, async (c) => {
    const admin = await seedAdmin(c);
    const missing = await clearOrderAttention(depsFor(c, admin), { orderId: randomUUID(), reason: "x" });
    assert.equal(missing.ok, false);
    if (!missing.ok) assert.equal(ERROR_HTTP_STATUS[missing.error.code as "ORDER_NOT_FOUND"], 404);

    const order = await seedOrder(c);
    const empty = await clearOrderAttention(depsFor(c, admin), { orderId: order.id, reason: "   " });
    assert.equal(empty.ok, false);
    if (!empty.ok) assert.equal(ERROR_HTTP_STATUS[empty.error.code as "VALIDATION_FAILED"], 422);

    const extra = await clearOrderAttention(depsFor(c, admin), {
      orderId: order.id,
      reason: "ok",
      status: "cancelled",
    } as never);
    assert.equal(extra.ok, false);
    if (!extra.ok) assert.equal(extra.error.code, "VALIDATION_FAILED");

    const anonymous = await clearOrderAttention(depsFor(c, null), { orderId: order.id, reason: "x" });
    assert.equal(anonymous.ok, false);
    if (!anonymous.ok) assert.equal(anonymous.error.code, "UNAUTHENTICATED");

    const customer = await clearOrderAttention(depsFor(c, { userId: randomUUID(), role: "customer" }), {
      orderId: order.id,
      reason: "x",
    });
    assert.equal(customer.ok, false);
    if (!customer.ok) assert.equal(customer.error.code, "FORBIDDEN");
  });
});

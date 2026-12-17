/**
 * DASH — métricas reales (AC-DASH-1..8). PG real: cada caso corre en una TX con
 * ROLLBACK y siembra sus propios pedidos; sesión fake para authz.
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
import {
  getDashboardMetrics,
  type DashboardDeps,
} from "../../src/features/admin/application/get-dashboard-metrics.ts";
import {
  readFraudQueue,
  readRecentTickets,
  tableExists,
} from "../../src/features/admin/data/metrics.ts";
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
      if (text === "BEGIN") return c.query("SAVEPOINT dash");
      if (text === "COMMIT") return c.query("RELEASE SAVEPOINT dash");
      if (text === "ROLLBACK") return c.query("ROLLBACK TO SAVEPOINT dash");
      return c.query(text, params);
    },
    release: () => {},
  };
  return {
    connect: async () => wrapper,
    query: (text: string, params?: unknown[]) => c.query(text, params),
  } as unknown as AdminDeps["pool"];
}

type SinkEvent = Parameters<NonNullable<AdminDeps["securitySink"]>>[0];

function depsFor(
  client: PoolClient,
  session: SessionDTO | null,
  events: SinkEvent[] = [],
): DashboardDeps {
  return {
    getSession: async () => session,
    getIp: async () => null,
    pool: savepointPool(client),
    invalidate: () => {},
    securitySink: (event) => events.push(event),
    enterRequestScope: async () => {},
  };
}

async function seedAdmin(c: PoolClient): Promise<SessionDTO> {
  const userId = randomUUID();
  await c.query(
    `INSERT INTO users (id, email, password_hash, role) VALUES ($1, $2, 'x', 'admin')`,
    [userId, `admin-${userId}@test.local`],
  );
  return { userId, role: "admin" };
}

type SeedOrder = {
  total: string;
  currency: "BOB" | "USD";
  status?: string;
  daysAgo?: number;
  needsAttention?: boolean;
};

async function seedOrder(c: PoolClient, input: SeedOrder): Promise<string> {
  const r = await c.query<{ id: string }>(
    `INSERT INTO orders (buyer_type, guest_email, price_audience, fx_rate_to_bob,
                         currency, status, needs_attention, subtotal, discount_total,
                         total, created_at)
     VALUES ('guest', $1, 'client', 6.96, $2, $3, $4, $5::numeric, 0, $5::numeric,
             now() - make_interval(days => $6))
     RETURNING id`,
    [
      `guest-${randomUUID()}@test.local`,
      input.currency,
      input.status ?? "paid",
      input.needsAttention ?? false,
      input.total,
      input.daysAgo ?? 0,
    ],
  );
  return r.rows[0].id;
}

/** Centavos exactos: comparar strings `numeric` con `Number` es ruido en el assert. */
function cents(value: string): number {
  return Math.round(Number(value) * 100);
}

async function sales(c: PoolClient) {
  const result = await getDashboardMetrics(depsFor(c, await seedAdmin(c)));
  assert.ok(result.ok);
  return { bob: cents(result.data.salesBob), usd: cents(result.data.salesUsd) };
}

test("pedido USD no suma a BOB y viceversa", { skip: !available }, async () => {
  await withTestTransaction(await testPool(), async (client) => {
    const before = await sales(client);
    await seedOrder(client, { total: "100.00", currency: "BOB" });
    await seedOrder(client, { total: "50.00", currency: "USD" });
    const after = await sales(client);
    assert.equal(after.bob - before.bob, 10_000);
    assert.equal(after.usd - before.usd, 5_000);
  });
});

test("cancelled/expired/pending_payment no suman", { skip: !available }, async () => {
  await withTestTransaction(await testPool(), async (client) => {
    const before = await sales(client);
    await seedOrder(client, { total: "10.00", currency: "BOB" });
    for (const status of ["cancelled", "expired", "pending_payment"]) {
      await seedOrder(client, { total: "99.00", currency: "BOB", status });
    }
    const after = await sales(client);
    assert.equal(after.bob - before.bob, 1_000);
  });
});

test("la ventana excluye pedidos fuera de los 30 días", { skip: !available }, async () => {
  await withTestTransaction(await testPool(), async (client) => {
    const before = await sales(client);
    await seedOrder(client, { total: "77.00", currency: "BOB", daysAgo: 40 });
    const after = await sales(client);
    assert.equal(after.bob, before.bob);
  });
});

test("sin tasa vigente ⇒ fxMissing=true (catálogo real)", { skip: !available }, async () => {
  await withTestTransaction(await testPool(), async (client) => {
    // `exchange_rates` es append-only por trigger; TRUNCATE dentro de la TX (rollback lo revierte).
    await client.query("TRUNCATE exchange_rates");
    const result = await getDashboardMetrics(depsFor(client, await seedAdmin(client)));
    assert.ok(result.ok);
    assert.equal(result.data.fxMissing, true);
  });
});

test("fuente ausente ⇒ unavailable, sin valor inventado", { skip: !available }, async () => {
  await withTestTransaction(await testPool(), async (client) => {
    assert.equal(await tableExists(client, "tabla_inexistente"), false);
    assert.equal(await tableExists(client, "fraud_decisions"), true);
    assert.deepEqual(await readRecentTickets(client), { status: "unavailable" });
    assert.equal((await readFraudQueue(client)).status, "ok");
  });
});

test("sin sesión ⇒ UNAUTHENTICATED; customer ⇒ FORBIDDEN", { skip: !available }, async () => {
  await withTestTransaction(await testPool(), async (client) => {
    const anonEvents: SinkEvent[] = [];
    const anon = await getDashboardMetrics(depsFor(client, null, anonEvents));
    assert.ok(!anon.ok);
    assert.equal(anon.error.code, "UNAUTHENTICATED");
    assert.equal(ERROR_HTTP_STATUS.UNAUTHENTICATED, 401);
    // El action id viaja al sink de seguridad: si se vacía, el log miente.
    assert.equal(anonEvents[0]?.event, "authn_missing");
    assert.equal(anonEvents[0]?.action, "dashboard.read");

    const customer = await getDashboardMetrics(
      depsFor(client, { userId: randomUUID(), role: "customer" }),
    );
    assert.ok(!customer.ok);
    assert.equal(customer.error.code, "FORBIDDEN");
    assert.equal(ERROR_HTTP_STATUS.FORBIDDEN, 403);
  });
});

test("days: default 7; fuera de 1..365 ⇒ VALIDATION_FAILED", { skip: !available }, async () => {
  await withTestTransaction(await testPool(), async (client) => {
    const deps = depsFor(client, await seedAdmin(client));

    const def = await getDashboardMetrics(deps);
    assert.ok(def.ok);
    assert.equal(def.data.days, 7);
    assert.equal(def.data.range, null);

    const ok = await getDashboardMetrics(deps, { days: 30 });
    assert.ok(ok.ok);
    assert.equal(ok.data.days, 30);

    for (const [days, code] of [
      [0, "too_small"],
      [366, "too_big"],
    ] as const) {
      const bad = await getDashboardMetrics(deps, { days });
      assert.ok(!bad.ok);
      assert.equal(bad.error.code, "VALIDATION_FAILED");
      // El detalle acota el problema al campo: "algo falló" no es diagnosticable.
      assert.ok(bad.error.fields?.days?.includes(code), `fields.days=${bad.error.fields?.days}`);
    }
  });
});

test("rango personalizado: inclusivo, cuenta días y rechaza invertido/inválido", { skip: !available }, async () => {
  await withTestTransaction(await testPool(), async (client) => {
    const deps = depsFor(client, await seedAdmin(client));

    const ok = await getDashboardMetrics(deps, { from: "2026-01-01", to: "2026-01-07" });
    assert.ok(ok.ok);
    assert.equal(ok.data.days, 7);
    assert.deepEqual(ok.data.range, { from: "2026-01-01", to: "2026-01-07" });

    const inverted = await getDashboardMetrics(deps, { from: "2026-01-07", to: "2026-01-01" });
    assert.ok(!inverted.ok);
    assert.equal(inverted.error.code, "VALIDATION_FAILED");

    const invalid = await getDashboardMetrics(deps, { from: "2026-02-31", to: "2026-03-01" });
    assert.ok(!invalid.ok);
    assert.equal(invalid.error.code, "VALIDATION_FAILED");

    const partial = await getDashboardMetrics(deps, { from: "2026-01-01" });
    assert.ok(!partial.ok);
    assert.equal(partial.error.code, "VALIDATION_FAILED");
  });
});

test("top 5 productos: solo pedidos vendidos de la ventana, ordenados por cantidad", { skip: !available }, async () => {
  await withTestTransaction(await testPool(), async (client) => {
    const deps = depsFor(client, await seedAdmin(client));
    const variantA = randomUUID();
    const variantB = randomUUID();
    for (const [id, title] of [
      [variantA, "Top A"],
      [variantB, "Top B"],
    ] as const) {
      const productId = randomUUID();
      await client.query(
        `INSERT INTO products (id, slug, title, description, status)
         VALUES ($1, $2, $3, 'desc', 'active')`,
        [productId, `p-${productId.slice(0, 8)}`, title],
      );
      await client.query(
        `INSERT INTO product_variants (id, product_id, name, fulfillment_type, price_mode, list_price, is_enabled)
         VALUES ($1, $2, 'Estándar', 'manual_chat', 'fixed', 10, true)`,
        [id, productId],
      );
    }
    const seedItemOrder = async (variantId: string, title: string, qty: number, total: string, status = "paid") => {
      const order = await seedOrder(client, { total, currency: "BOB", status });
      await client.query(
        `INSERT INTO order_items (order_id, variant_id, product_title, variant_name, fulfillment_type,
                                  quantity, list_price, unit_price, line_total, fulfillment_status)
         VALUES ($1, $2, $3, 'Estándar', 'manual_chat', $4, 10, 10, $5, 'pending')`,
        [order, variantId, title, qty, total],
      );
    };
    await seedItemOrder(variantA, "Top A", 5, "50.00");
    await seedItemOrder(variantA, "Top A", 2, "20.00");
    await seedItemOrder(variantB, "Top B", 3, "30.00");
    await seedItemOrder(variantB, "Top B", 9, "90.00", "cancelled");

    const result = await getDashboardMetrics(deps, { days: 7 });
    assert.ok(result.ok);
    const top = result.data.topProducts;
    assert.equal(top[0]?.productTitle, "Top A");
    assert.equal(top[0]?.quantity, 7);
    assert.equal(cents(top[0]?.total ?? "0"), 7_000);
    assert.equal(top.find((row) => row.productTitle === "Top B")?.quantity, 3);
  });
});

test("top 5 clientes: agrupa registrados e invitados por importe en la ventana", { skip: !available }, async () => {
  await withTestTransaction(await testPool(), async (client) => {
    const deps = depsFor(client, await seedAdmin(client));
    const buyer = randomUUID();
    await client.query(
      `INSERT INTO users (id, email, password_hash, full_name, role) VALUES ($1, $2, 'x', 'Ana Compradora', 'customer')`,
      [buyer, `ana-${buyer}@test.local`],
    );
    const order1 = await seedOrder(client, { total: "120.00", currency: "BOB" });
    await client.query(`UPDATE orders SET user_id = $2, buyer_type = 'customer' WHERE id = $1`, [order1, buyer]);
    const order2 = await seedOrder(client, { total: "80.00", currency: "BOB" });
    await client.query(`UPDATE orders SET user_id = $2, buyer_type = 'customer' WHERE id = $1`, [order2, buyer]);

    const result = await getDashboardMetrics(deps, { days: 7 });
    assert.ok(result.ok);
    const top = result.data.topCustomers;
    const ana = top.find((row) => row.userId === buyer);
    assert.ok(ana, "comprador registrado presente");
    assert.equal(ana.label, "Ana Compradora");
    assert.equal(ana.orderCount, 2);
    assert.equal(cents(ana.total), 20_000);
  });
});

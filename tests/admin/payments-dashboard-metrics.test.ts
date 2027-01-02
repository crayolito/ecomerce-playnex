/**
 * PAGOS-DASH — lecturas reales del apartado `/admin/pagos` contra PG real.
 * Cada caso corre en una TX con ROLLBACK y siembra sus propios pedidos/pagos.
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
  getPaymentsDashboard,
  type PaymentsDashboardDeps,
} from "../../src/features/admin/application/get-payments-dashboard.ts";
import type { AdminDeps } from "../../src/features/admin/data/admin-mutation.ts";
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

function savepointPool(c: PoolClient): AdminDeps["pool"] {
  const wrapper = {
    query: (text: string, params?: unknown[]) => {
      if (text === "BEGIN") return c.query("SAVEPOINT paydash");
      if (text === "COMMIT") return c.query("RELEASE SAVEPOINT paydash");
      if (text === "ROLLBACK") return c.query("ROLLBACK TO SAVEPOINT paydash");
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
): PaymentsDashboardDeps {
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

async function seedCustomer(c: PoolClient): Promise<SessionDTO> {
  const userId = randomUUID();
  await c.query(
    `INSERT INTO users (id, email, password_hash, role) VALUES ($1, $2, 'x', 'customer')`,
    [userId, `customer-${userId}@test.local`],
  );
  return { userId, role: "customer" };
}

type SeedOrder = {
  total: string;
  currency?: "BOB" | "USD";
  status?: string;
  fxRateToBob?: string;
  daysAgo?: number;
  createdAt?: string;
  paidAt?: string | null;
};

async function seedOrder(c: PoolClient, input: SeedOrder): Promise<string> {
  const r = await c.query<{ id: string }>(
    `INSERT INTO orders (buyer_type, guest_email, price_audience, fx_rate_to_bob,
                         currency, status, needs_attention, subtotal, discount_total,
                         total, created_at, paid_at)
     VALUES ('guest', $1, 'client', $2::numeric, $3, $4, false,
             $5::numeric, 0, $5::numeric,
             COALESCE($6::timestamptz, now() - make_interval(days => $7)),
             $8::timestamptz)
     RETURNING id`,
    [
      `guest-${randomUUID()}@test.local`,
      input.fxRateToBob ?? "6.96",
      input.currency ?? "BOB",
      input.status ?? "paid",
      input.total,
      input.createdAt ?? null,
      input.daysAgo ?? 0,
      input.paidAt ?? null,
    ],
  );
  return r.rows[0].id;
}

async function seedVariant(
  c: PoolClient,
  title: string,
  variantName = "Estándar",
): Promise<{ variantId: string; productTitle: string; variantName: string }> {
  const productId = randomUUID();
  const variantId = randomUUID();
  await c.query(
    `INSERT INTO products (id, slug, title, description, status)
     VALUES ($1, $2, $3, 'desc', 'active')`,
    [productId, `p-${productId.slice(0, 8)}`, title],
  );
  await c.query(
    `INSERT INTO product_variants (id, product_id, name, fulfillment_type, price_mode, list_price, is_enabled)
     VALUES ($1, $2, $3, 'manual_chat', 'fixed', 10, true)`,
    [variantId, productId, variantName],
  );
  return { variantId, productTitle: title, variantName };
}

async function seedItem(
  c: PoolClient,
  orderId: string,
  variant: { variantId: string; productTitle: string; variantName: string },
  input: { quantity: number; lineTotal: string; unitPrice?: string; costBob?: string | null },
): Promise<void> {
  await c.query(
    `INSERT INTO order_items (order_id, variant_id, product_title, variant_name, fulfillment_type,
                              quantity, list_price, unit_price, line_total, cost_bob, fulfillment_status)
     VALUES ($1, $2, $3, $4, 'manual_chat', $5, $6::numeric, $6::numeric, $7::numeric, $8::numeric, 'pending')`,
    [
      orderId,
      variant.variantId,
      variant.productTitle,
      variant.variantName,
      input.quantity,
      input.unitPrice ?? input.lineTotal,
      input.lineTotal,
      input.costBob ?? null,
    ],
  );
}

type SeedPayment = {
  orderId: string;
  methodCode: string;
  status?: "confirmed" | "late_confirmed" | "pending" | "failed" | "expired";
  amountBob: string;
  currency?: string;
  confirmedAt?: string | null;
  createdAt?: string;
};

async function seedPayment(c: PoolClient, input: SeedPayment): Promise<void> {
  const status = input.status ?? "confirmed";
  const confirmed = status === "confirmed" || status === "late_confirmed";
  await c.query(
    `INSERT INTO payments (order_id, method_code, status, currency, amount_expected,
                           amount_received, amount_bob, confirmed_at, created_at)
     VALUES ($1, $2, $3, $4, $5::numeric, $6::numeric, $5::numeric, $7::timestamptz,
             COALESCE($8::timestamptz, now()))`,
    [
      input.orderId,
      input.methodCode,
      status,
      input.currency ?? "BOB",
      input.amountBob,
      confirmed ? input.amountBob : null,
      confirmed ? input.confirmedAt ?? new Date().toISOString() : null,
      input.createdAt ?? null,
    ],
  );
}

function methodRow(
  result: Awaited<ReturnType<typeof getPaymentsDashboard>>,
  code: string,
) {
  assert.ok(result.ok);
  const row = result.data.methods.find((item) => item.methodCode === code);
  assert.ok(row, `método ${code} presente`);
  return row;
}

test("métodos: solo pagos confirmados suman cantidad y total en Bs", { skip: !available }, async () => {
  await withTestTransaction(await testPool(), async (client) => {
    const deps = depsFor(client, await seedAdmin(client));
    const before = await getPaymentsDashboard(deps, { days: 7 });
    assert.ok(before.ok);
    const beforeQr = methodRow(before, "qr_bob");
    const beforeBinance = methodRow(before, "binance_pay");
    const beforeWallet = methodRow(before, "wallet");

    const orderQr = await seedOrder(client, { total: "50.00" });
    await seedPayment(client, { orderId: orderQr, methodCode: "qr_bob", amountBob: "50.00" });
    const orderBinance = await seedOrder(client, { total: "100.00" });
    await seedPayment(client, { orderId: orderBinance, methodCode: "binance_pay", amountBob: "100.00" });

    // No confirmados: no deben sumar ni contar.
    const orderPending = await seedOrder(client, { total: "30.00", status: "pending_payment" });
    await seedPayment(client, { orderId: orderPending, methodCode: "binance_pay", status: "pending", amountBob: "30.00" });
    const orderFailed = await seedOrder(client, { total: "20.00", status: "pending_payment" });
    await seedPayment(client, { orderId: orderFailed, methodCode: "qr_bob", status: "failed", amountBob: "20.00" });
    const orderLate = await seedOrder(client, { total: "15.00", status: "cancelled" });
    await seedPayment(client, { orderId: orderLate, methodCode: "qr_bob", status: "late_confirmed", amountBob: "15.00" });

    const afterResult = await getPaymentsDashboard(deps, { days: 7 });
    assert.ok(afterResult.ok);
    const afterQr = methodRow(afterResult, "qr_bob");
    const afterBinance = methodRow(afterResult, "binance_pay");
    const afterWallet = methodRow(afterResult, "wallet");

    assert.equal(afterQr.paymentCount - beforeQr.paymentCount, 1);
    assert.equal(Number(afterQr.totalBob) - Number(beforeQr.totalBob), 50);
    assert.equal(afterBinance.paymentCount - beforeBinance.paymentCount, 1);
    assert.equal(Number(afterBinance.totalBob) - Number(beforeBinance.totalBob), 100);
    assert.equal(afterWallet.paymentCount - beforeWallet.paymentCount, 0);
    assert.equal(
      Number(afterWallet.totalBob) - Number(beforeWallet.totalBob),
      0,
    );
    assert.deepEqual(
      afterResult.data.methods.map((row) => row.methodCode),
      ["binance_pay", "qr_bob", "wallet"],
    );
  });
});

test("ventana: pagos viejos quedan fuera de días y entran en rango explícito", { skip: !available }, async () => {
  await withTestTransaction(await testPool(), async (client) => {
    const deps = depsFor(client, await seedAdmin(client));
    const variant = await seedVariant(client, "Producto Antiguo");
    const order = await seedOrder(client, {
      total: "40.00",
      createdAt: "2020-01-02T12:00:00.000Z",
      paidAt: "2020-01-02T12:00:00.000Z",
    });
    await seedItem(client, order, variant, { quantity: 1, lineTotal: "40.00", costBob: "25.00" });
    await seedPayment(client, {
      orderId: order,
      methodCode: "qr_bob",
      amountBob: "40.00",
      confirmedAt: "2020-01-02T12:00:00.000Z",
      createdAt: "2020-01-02T12:00:00.000Z",
    });

    const days = await getPaymentsDashboard(deps, { days: 7 });
    assert.ok(days.ok);
    assert.equal(days.data.products.some((row) => row.productTitle === "Producto Antiguo"), false);

    const range = await getPaymentsDashboard(deps, {
      from: "2020-01-01",
      to: "2020-01-03",
    });
    assert.ok(range.ok);
    const row = range.data.products.find((item) => item.productTitle === "Producto Antiguo");
    assert.ok(row, "producto dentro del rango explícito");
    assert.equal(row.revenueBob, "40.00");
    assert.equal(row.costBob, "25.00");
    assert.equal(row.profitBob, "15.00");
    assert.equal(row.methodCode, "qr_bob");
  });
});

test("productos: agrupa por variante+método, suma costo/ganancia y no inventa costos", { skip: !available }, async () => {
  await withTestTransaction(await testPool(), async (client) => {
    const deps = depsFor(client, await seedAdmin(client));
    const variantA = await seedVariant(client, "Juego A");
    const variantB = await seedVariant(client, "Juego B");
    const window = { from: "2002-02-02", to: "2002-02-03" };
    const at = "2002-02-02T12:00:00.000Z";
    const orderTime = { createdAt: at, paidAt: at };
    const paymentTime = { confirmedAt: at, createdAt: at };

    const orderA1 = await seedOrder(client, { total: "20.00", ...orderTime });
    await seedItem(client, orderA1, variantA, {
      quantity: 2,
      unitPrice: "10.00",
      lineTotal: "20.00",
      costBob: "6.00",
    });
    await seedPayment(client, { orderId: orderA1, methodCode: "qr_bob", amountBob: "20.00", ...paymentTime });

    const orderA2 = await seedOrder(client, { total: "10.00", ...orderTime });
    await seedItem(client, orderA2, variantA, { quantity: 1, lineTotal: "10.00", costBob: "6.00" });
    await seedPayment(client, { orderId: orderA2, methodCode: "qr_bob", amountBob: "10.00", ...paymentTime });

    const orderA3 = await seedOrder(client, { total: "10.00", ...orderTime });
    await seedItem(client, orderA3, variantA, { quantity: 1, lineTotal: "10.00", costBob: "6.00" });
    await seedPayment(client, { orderId: orderA3, methodCode: "binance_pay", amountBob: "10.00", ...paymentTime });

    const orderB = await seedOrder(client, { total: "15.00", ...orderTime });
    await seedItem(client, orderB, variantB, { quantity: 1, lineTotal: "15.00", costBob: null });
    await seedPayment(client, { orderId: orderB, methodCode: "qr_bob", amountBob: "15.00", ...paymentTime });

    // Pedido pagado sin fila de pago confirmada (alta manual): aparece sin método.
    const orderManual = await seedOrder(client, { total: "5.00", ...orderTime });
    await seedItem(client, orderManual, variantA, { quantity: 1, lineTotal: "5.00", costBob: "2.00" });

    const result = await getPaymentsDashboard(deps, window);
    assert.ok(result.ok);
    const rows = result.data.products;

    const aQr = rows.find(
      (row) => row.productTitle === "Juego A" && row.methodCode === "qr_bob",
    );
    assert.ok(aQr);
    assert.equal(aQr.quantity, 3);
    assert.equal(aQr.revenueBob, "30.00");
    assert.equal(aQr.costBob, "18.00");
    assert.equal(aQr.profitBob, "12.00");

    const aBinance = rows.find(
      (row) => row.productTitle === "Juego A" && row.methodCode === "binance_pay",
    );
    assert.ok(aBinance);
    assert.equal(aBinance.revenueBob, "10.00");
    assert.equal(aBinance.profitBob, "4.00");

    const bRow = rows.find((row) => row.productTitle === "Juego B");
    assert.ok(bRow);
    assert.equal(bRow.costBob, null);
    assert.equal(bRow.profitBob, null);

    const manualRow = rows.find(
      (row) => row.productTitle === "Juego A" && row.methodCode === null,
    );
    assert.ok(manualRow);
    assert.equal(manualRow.revenueBob, "5.00");
    assert.equal(manualRow.profitBob, "3.00");

    assert.equal(result.data.productsTotal, rows.length);
    assert.equal(result.data.page, 1);
  });
});

test("productos USD: convierte el ingreso a Bs con el FX congelado del pedido", { skip: !available }, async () => {
  await withTestTransaction(await testPool(), async (client) => {
    const deps = depsFor(client, await seedAdmin(client));
    const variant = await seedVariant(client, "Juego USD");
    const order = await seedOrder(client, {
      total: "10.00",
      currency: "USD",
      fxRateToBob: "6.96",
    });
    await seedItem(client, order, variant, { quantity: 1, lineTotal: "10.00", costBob: "3.00" });
    await seedPayment(client, {
      orderId: order,
      methodCode: "binance_pay",
      currency: "USD",
      amountBob: "69.60",
    });

    const result = await getPaymentsDashboard(deps, { days: 7 });
    assert.ok(result.ok);
    const row = result.data.products.find((item) => item.productTitle === "Juego USD");
    assert.ok(row);
    assert.equal(row.revenueBob, "69.60");
    assert.equal(row.costBob, "3.00");
    assert.equal(row.profitBob, "66.60");
  });
});

test("authz: anónimo ⇒ UNAUTHENTICATED, cliente ⇒ FORBIDDEN, sin tocar datos", { skip: !available }, async () => {
  await withTestTransaction(await testPool(), async (client) => {
    const anonEvents: SinkEvent[] = [];
    const anon = await getPaymentsDashboard(depsFor(client, null, anonEvents), { days: 7 });
    assert.equal(anon.ok, false);
    if (!anon.ok) assert.equal(anon.error.code, "UNAUTHENTICATED");
    assert.equal(anonEvents.some((event) => event.event === "authn_missing"), true);

    const customerEvents: SinkEvent[] = [];
    const customerSession = await seedCustomer(client);
    const customer = await getPaymentsDashboard(
      depsFor(client, customerSession, customerEvents),
      { days: 7 },
    );
    assert.equal(customer.ok, false);
    if (!customer.ok) assert.equal(customer.error.code, "FORBIDDEN");
    assert.equal(
      customerEvents.some(
        (event) => event.event === "authz_denied" && event.userId === customerSession.userId,
      ),
      true,
    );
  });
});

test("validación: página inválida ⇒ VALIDATION_FAILED; página fuera de rango se ajusta", { skip: !available }, async () => {
  await withTestTransaction(await testPool(), async (client) => {
    const deps = depsFor(client, await seedAdmin(client));
    const invalid = await getPaymentsDashboard(deps, { days: 7, page: 0 });
    assert.equal(invalid.ok, false);
    if (!invalid.ok) assert.equal(invalid.error.code, "VALIDATION_FAILED");

    const clamped = await getPaymentsDashboard(deps, { days: 7, page: 999 });
    assert.ok(clamped.ok);
    const expectedPage = Math.max(
      1,
      Math.ceil(clamped.data.productsTotal / clamped.data.pageSize),
    );
    assert.equal(clamped.data.page, expectedPage);
    assert.equal(clamped.data.pageSize, 25);
  });
});

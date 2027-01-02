/**
 * S4 — `/admin/pagos` separado por método: totales confirmados, productos por
 * método y paginación independiente por sección (Binance Pay, QR Boliviano,
 * Saldo de la tienda y otros/sin método solo si existen).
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
import { React, loadComponent, renderToHtml } from "../home-editable/render-helper.mjs";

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
      if (text === "BEGIN") return c.query("SAVEPOINT paysec");
      if (text === "COMMIT") return c.query("RELEASE SAVEPOINT paysec");
      if (text === "ROLLBACK") return c.query("ROLLBACK TO SAVEPOINT paysec");
      return c.query(text, params);
    },
    release: () => {},
  };
  return {
    connect: async () => wrapper,
    query: (text: string, params?: unknown[]) => c.query(text, params),
  } as unknown as AdminDeps["pool"];
}

function depsFor(client: PoolClient, session: SessionDTO): PaymentsDashboardDeps {
  return {
    getSession: async () => session,
    getIp: async () => null,
    pool: savepointPool(client),
    invalidate: () => {},
    securitySink: () => {},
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

async function seedVariant(c: PoolClient, title: string): Promise<string> {
  const productId = randomUUID();
  const variantId = randomUUID();
  await c.query(
    `INSERT INTO products (id, slug, title, description, status)
     VALUES ($1, $2, $3, 'desc', 'active')`,
    [productId, `s-${productId.slice(0, 8)}`, title],
  );
  await c.query(
    `INSERT INTO product_variants (id, product_id, name, fulfillment_type, price_mode, list_price, is_enabled)
     VALUES ($1, $2, 'Estándar', 'manual_chat', 'fixed', 10, true)`,
    [variantId, productId],
  );
  return variantId;
}

const TEST_WINDOW = { from: "1999-05-05", to: "1999-05-06" };
const TEST_TIME = "1999-05-05T12:00:00Z";

async function seedOrder(c: PoolClient, total = "10.00"): Promise<string> {
  const r = await c.query<{ id: string }>(
    `INSERT INTO orders (buyer_type, guest_email, price_audience, fx_rate_to_bob,
                         currency, status, needs_attention, subtotal, discount_total, total,
                         created_at, paid_at)
     VALUES ('guest', $1, 'client', 6.96, 'BOB', 'paid', false,
             $2::numeric, 0, $2::numeric, $3::timestamptz, $3::timestamptz)
     RETURNING id`,
    [`guest-${randomUUID()}@test.local`, total, TEST_TIME],
  );
  return r.rows[0].id;
}

async function seedItem(
  c: PoolClient,
  orderId: string,
  variantId: string,
  title: string,
  costBob = "3.00",
): Promise<void> {
  await c.query(
    `INSERT INTO order_items (order_id, variant_id, product_title, variant_name, fulfillment_type,
                              quantity, list_price, unit_price, line_total, cost_bob, fulfillment_status)
     VALUES ($1, $2, $3, 'Estándar', 'manual_chat', 1, 10, 10, 10, $4::numeric, 'pending')`,
    [orderId, variantId, title, costBob],
  );
}

async function seedPayment(
  c: PoolClient,
  orderId: string,
  methodCode: string,
  amountBob: string,
): Promise<void> {
  await c.query(
    `INSERT INTO payments (order_id, method_code, status, currency, amount_expected,
                           amount_received, amount_bob, confirmed_at, created_at)
     VALUES ($1, $2, 'confirmed', 'BOB', $3::numeric, $3::numeric, $3::numeric,
             $4::timestamptz, $4::timestamptz)`,
    [orderId, methodCode, amountBob, TEST_TIME],
  );
}

async function seedTopup(
  c: PoolClient,
  input: { amountBob: string; noteCode: string; status?: string },
): Promise<void> {
  const userId = randomUUID();
  await c.query(
    `INSERT INTO users (id, email, role) VALUES ($1, $2, 'customer')`,
    [userId, `topup-${userId}@test.local`],
  );
  await c.query(
    `INSERT INTO wallet_topups (user_id, amount_bob, base_usdt, amount_usdt_expected,
                                fx_rate_to_bob, note_code, status, provider_ref,
                                token_hash, expires_at, confirmed_at, created_at)
     VALUES ($1, $2::numeric, 1, 1, 6.96, $3, $4, $5, $6,
             $7::timestamptz, $7::timestamptz, $7::timestamptz)`,
    [
      userId,
      input.amountBob,
      input.noteCode,
      input.status ?? "confirmed",
      `ref-${randomUUID()}`,
      `tok-${randomUUID()}`,
      TEST_TIME,
    ],
  );
}

test("S4: secciones por método con productos aislados, totales y 'otros' solo si existe", { skip: !available }, async () => {
  await withTestTransaction(await testPool(), async (client) => {
    const deps = depsFor(client, await seedAdmin(client));
    const variant = await seedVariant(client, "Juego Secciones");

    const orderBinance = await seedOrder(client);
    await seedItem(client, orderBinance, variant, "Producto Binance");
    await seedPayment(client, orderBinance, "binance_pay", "80.00");

    const orderQr = await seedOrder(client);
    await seedItem(client, orderQr, variant, "Producto QR");
    await seedPayment(client, orderQr, "qr_bob", "50.00");

    const orderWallet = await seedOrder(client);
    await seedItem(client, orderWallet, variant, "Producto Saldo");
    await seedPayment(client, orderWallet, "wallet", "30.00");

    // Pedido pagado sin pago confirmado (alta manual) ⇒ apartado "otros".
    const orderManual = await seedOrder(client);
    await seedItem(client, orderManual, variant, "Producto Manual");

    await seedTopup(client, { amountBob: "40.00", noteCode: "ABCDE" });

    const result = await getPaymentsDashboard(deps, TEST_WINDOW);
    assert.ok(result.ok);
    if (!result.ok) return;
    const sections = result.data.sections ?? [];
    assert.equal(result.data.walletTopups?.count, 1);
    assert.equal(result.data.walletTopups?.totalBob, "40.00");
    assert.equal(result.data.walletTopups?.items.length, 1);
    assert.equal(result.data.walletTopups?.items[0]?.noteCode, "ABCDE");
    assert.equal(result.data.walletTopups?.items[0]?.status, "confirmed");
    assert.deepEqual(
      sections.map((section) => section.key),
      ["binance_pay", "qr_bob", "wallet", "other"],
    );

    const binance = sections.find((s) => s.key === "binance_pay");
    assert.ok(binance);
    assert.equal(binance.title, "Binance Pay");
    assert.equal(binance.paymentCount, 1);
    assert.equal(binance.totalBob, "80.00");
    assert.deepEqual(binance.products.map((p) => p.productTitle), ["Producto Binance"]);
    assert.equal(binance.productsTotal, 1);

    const qr = sections.find((s) => s.key === "qr_bob");
    assert.ok(qr);
    assert.equal(qr.title, "QR Boliviano");
    assert.equal(qr.paymentCount, 1);
    assert.equal(qr.totalBob, "50.00");
    assert.deepEqual(qr.products.map((p) => p.productTitle), ["Producto QR"]);
    assert.equal(qr.products[0]?.methodCode, "qr_bob");

    const wallet = sections.find((s) => s.key === "wallet");
    assert.ok(wallet);
    assert.equal(wallet.title, "Saldo de la tienda");
    assert.equal(wallet.paymentCount, 1);
    assert.equal(wallet.totalBob, "30.00");
    assert.equal(wallet.products[0]?.productTitle, "Producto Saldo");

    const other = sections.find((s) => s.key === "other");
    assert.ok(other);
    assert.equal(other.products.length, 1);
    assert.equal(other.products[0]?.methodCode, null);
    assert.equal(other.products[0]?.productTitle, "Producto Manual");
  });
});

test("S4: without método/otros se omite si no existe", { skip: !available }, async () => {
  await withTestTransaction(await testPool(), async (client) => {
    const deps = depsFor(client, await seedAdmin(client));
    const variant = await seedVariant(client, "Solo Binance");
    const order = await seedOrder(client);
    await seedItem(client, order, variant, "Solo Binance");
    await seedPayment(client, order, "binance_pay", "10.00");

    const result = await getPaymentsDashboard(deps, TEST_WINDOW);
    assert.ok(result.ok);
    if (!result.ok) return;
    assert.deepEqual(
      (result.data.sections ?? []).map((section) => section.key),
      ["binance_pay", "qr_bob", "wallet"],
    );
  });
});

test("S4: paginación independiente por método y validación de páginas", { skip: !available }, async () => {
  await withTestTransaction(await testPool(), async (client) => {
    const deps = depsFor(client, await seedAdmin(client));
    const variant = await seedVariant(client, "Muchos QR");

    const orderQr = await seedOrder(client, "260.00");
    // 26 grupos distintos (mismo variant, distinto product_title) ⇒ 2 páginas de 25.
    await client.query(
      `INSERT INTO order_items (order_id, variant_id, product_title, variant_name, fulfillment_type,
                                quantity, list_price, unit_price, line_total, cost_bob, fulfillment_status)
       SELECT $1, $2, 'Paginado ' || lpad(g::text, 2, '0'), 'Estándar', 'manual_chat',
              1, 10, 10, 10, 3, 'pending'
         FROM generate_series(1, 26) AS g`,
      [orderQr, variant],
    );
    await seedPayment(client, orderQr, "qr_bob", "260.00");

    const orderBinance = await seedOrder(client);
    await seedItem(client, orderBinance, variant, "Único Binance");
    await seedPayment(client, orderBinance, "binance_pay", "10.00");

    const page2 = await getPaymentsDashboard(deps, { ...TEST_WINDOW, pages: { qr_bob: 2 } });
    assert.ok(page2.ok);
    if (!page2.ok) return;
    const qrSection = (page2.data.sections ?? []).find((s) => s.key === "qr_bob");
    assert.ok(qrSection);
    assert.equal(qrSection.productsTotal, 26);
    assert.equal(qrSection.page, 2);
    assert.equal(qrSection.products.length, 1);
    const binanceSection = (page2.data.sections ?? []).find((s) => s.key === "binance_pay");
    assert.ok(binanceSection);
    assert.equal(binanceSection.page, 1);
    assert.equal(binanceSection.products[0]?.productTitle, "Único Binance");

    const invalid = await getPaymentsDashboard(deps, { ...TEST_WINDOW, pages: { qr_bob: 0 } });
    assert.equal(invalid.ok, false);
    if (!invalid.ok) assert.equal(invalid.error.code, "VALIDATION_FAILED");
  });
});

test("S8: productos pagados con búsqueda, faceta de costo, orden y paginación en SQL", { skip: !available }, async () => {
  await withTestTransaction(await testPool(), async (client) => {
    const deps = depsFor(client, await seedAdmin(client));
    const alpha = await seedVariant(client, "Alpha Quest");
    const beta = await seedVariant(client, "Beta Quest");
    const gamma = await seedVariant(client, "Gamma Quest");

    const seedRow = async (
      variantId: string,
      title: string,
      quantity: number,
      lineTotal: string,
      costBob: string | null,
    ) => {
      const order = await seedOrder(client, lineTotal);
      await client.query(
        `INSERT INTO order_items (order_id, variant_id, product_title, variant_name, fulfillment_type,
                                  quantity, list_price, unit_price, line_total, cost_bob, fulfillment_status)
         VALUES ($1, $2, $3, 'Estándar', 'manual_chat', $4::int, round($5::numeric / $4::int, 2),
                 round($5::numeric / $4::int, 2), $5::numeric, $6::numeric, 'pending')`,
        [order, variantId, title, quantity, lineTotal, costBob],
      );
      await seedPayment(client, order, "qr_bob", lineTotal);
    };

    await seedRow(alpha, "Alpha Quest", 2, "20.00", "3.00");
    await seedRow(beta, "Beta Quest", 1, "15.00", null);
    await seedRow(gamma, "Gamma Quest", 5, "50.00", "4.00");

    const search = await getPaymentsDashboard(deps, {
      ...TEST_WINDOW,
      productsTable: { q: "  alpha  " },
    });
    assert.ok(search.ok);
    if (!search.ok) return;
    const searchQr = (search.data.sections ?? []).find((s) => s.key === "qr_bob");
    assert.ok(searchQr);
    assert.equal(searchQr.productsTotal, 1);
    assert.deepEqual(searchQr.products.map((p) => p.productTitle), ["Alpha Quest"]);
    assert.equal(searchQr.table.q, "alpha");

    const noCost = await getPaymentsDashboard(deps, {
      ...TEST_WINDOW,
      productsTable: { facets: { cost: ["none", "desconocido"] } },
    });
    assert.ok(noCost.ok);
    if (!noCost.ok) return;
    const noCostQr = (noCost.data.sections ?? []).find((s) => s.key === "qr_bob");
    assert.ok(noCostQr);
    assert.equal(noCostQr.productsTotal, 1);
    assert.deepEqual(noCostQr.products.map((p) => p.productTitle), ["Beta Quest"]);
    assert.deepEqual(noCostQr.table.facets.cost, ["none"]);

    const withCost = await getPaymentsDashboard(deps, {
      ...TEST_WINDOW,
      productsTable: { facets: { cost: ["has"] } },
    });
    assert.ok(withCost.ok);
    if (!withCost.ok) return;
    const withCostQr = (withCost.data.sections ?? []).find((s) => s.key === "qr_bob");
    assert.ok(withCostQr);
    assert.equal(withCostQr.productsTotal, 2);
    assert.deepEqual(
      withCostQr.products.map((p) => p.productTitle),
      ["Gamma Quest", "Alpha Quest"],
    );

    const sorted = await getPaymentsDashboard(deps, {
      ...TEST_WINDOW,
      productsTable: { sort: "revenueBob", dir: "asc" },
    });
    assert.ok(sorted.ok);
    if (!sorted.ok) return;
    const sortedQr = (sorted.data.sections ?? []).find((s) => s.key === "qr_bob");
    assert.ok(sortedQr);
    assert.deepEqual(
      sortedQr.products.map((p) => p.productTitle),
      ["Beta Quest", "Alpha Quest", "Gamma Quest"],
    );
    assert.equal(sortedQr.table.sort, "revenueBob");
    assert.equal(sortedQr.table.dir, "asc");

    const invalidSort = await getPaymentsDashboard(deps, {
      ...TEST_WINDOW,
      productsTable: { sort: "drop table", dir: "desc" },
    });
    assert.ok(invalidSort.ok);
    if (!invalidSort.ok) return;
    const invalidSortQr = (invalidSort.data.sections ?? []).find((s) => s.key === "qr_bob");
    assert.ok(invalidSortQr);
    assert.equal(invalidSortQr.table.sort, null);
    assert.equal(invalidSortQr.products[0]?.productTitle, "Gamma Quest");

    const withMethod = await getPaymentsDashboard(deps, {
      ...TEST_WINDOW,
      productsTable: { facets: { method: ["qr_bob"] } },
    });
    assert.ok(withMethod.ok);
    if (!withMethod.ok) return;
    const withMethodQr = (withMethod.data.sections ?? []).find((s) => s.key === "qr_bob");
    assert.ok(withMethodQr);
    assert.equal(withMethodQr.productsTotal, 3);
  });
});

test("S8: recargas de saldo con búsqueda, faceta de estado, orden y paginación en SQL", { skip: !available }, async () => {
  await withTestTransaction(await testPool(), async (client) => {
    const deps = depsFor(client, await seedAdmin(client));
    const userId = randomUUID();
    await client.query(
      `INSERT INTO users (id, email, role) VALUES ($1, $2, 'customer')`,
      [userId, `bulk-topup-${userId}@test.local`],
    );
    const bulkInsert = async (
      count: number,
      noteCode: string,
      status: string,
      amountBob: string,
    ) => {
      await client.query(
        `INSERT INTO wallet_topups (user_id, amount_bob, base_usdt, amount_usdt_expected,
                                    fx_rate_to_bob, note_code, status, provider_ref,
                                    token_hash, expires_at, confirmed_at, created_at)
         SELECT $1, $2::numeric, 1, 1, 6.96, $3, $4,
                'ref-' || gen_random_uuid(), 'tok-' || gen_random_uuid(),
                $5::timestamptz, $5::timestamptz, $5::timestamptz
           FROM generate_series(1, $6::int)`,
        [userId, amountBob, noteCode, status, TEST_TIME, count],
      );
    };
    await bulkInsert(26, "ABCDE", "confirmed", "40.00");
    await bulkInsert(1, "FGHJK", "late_confirmed", "70.00");

    const first = await getPaymentsDashboard(deps, TEST_WINDOW);
    assert.ok(first.ok);
    if (!first.ok) return;
    assert.equal(first.data.walletTopups?.itemsTotal, 27);
    assert.equal(first.data.walletTopups?.page, 1);
    assert.equal(first.data.walletTopups?.items.length, 25);
    assert.equal(first.data.walletTopups?.count, 27);
    assert.equal(first.data.walletTopups?.totalBob, "1110.00");

    const second = await getPaymentsDashboard(deps, {
      ...TEST_WINDOW,
      topupsTable: { page: 2 },
    });
    assert.ok(second.ok);
    if (!second.ok) return;
    assert.equal(second.data.walletTopups?.page, 2);
    assert.equal(second.data.walletTopups?.items.length, 2);

    const clamped = await getPaymentsDashboard(deps, {
      ...TEST_WINDOW,
      topupsTable: { page: 999 },
    });
    assert.ok(clamped.ok);
    if (!clamped.ok) return;
    assert.equal(clamped.data.walletTopups?.page, 2);
    assert.equal(clamped.data.walletTopups?.items.length, 2);

    const invalid = await getPaymentsDashboard(deps, {
      ...TEST_WINDOW,
      topupsTable: { page: 0 },
    });
    assert.equal(invalid.ok, false);
    if (!invalid.ok) assert.equal(invalid.error.code, "VALIDATION_FAILED");

    const byCode = await getPaymentsDashboard(deps, {
      ...TEST_WINDOW,
      topupsTable: { q: "fghj" },
    });
    assert.ok(byCode.ok);
    if (!byCode.ok) return;
    assert.equal(byCode.data.walletTopups?.itemsTotal, 1);
    assert.equal(byCode.data.walletTopups?.items[0]?.noteCode, "FGHJK");
    assert.equal(byCode.data.walletTopups?.table.q, "fghj");

    const lateOnly = await getPaymentsDashboard(deps, {
      ...TEST_WINDOW,
      topupsTable: { facets: { status: ["late_confirmed", "inventado"] } },
    });
    assert.ok(lateOnly.ok);
    if (!lateOnly.ok) return;
    assert.equal(lateOnly.data.walletTopups?.itemsTotal, 1);
    assert.equal(lateOnly.data.walletTopups?.items[0]?.noteCode, "FGHJK");
    assert.deepEqual(lateOnly.data.walletTopups?.table.facets.status, [
      "late_confirmed",
    ]);

    const sorted = await getPaymentsDashboard(deps, {
      ...TEST_WINDOW,
      topupsTable: { sort: "amountBob", dir: "desc" },
    });
    assert.ok(sorted.ok);
    if (!sorted.ok) return;
    assert.equal(sorted.data.walletTopups?.items[0]?.amountBob, "70.00");
    assert.equal(sorted.data.walletTopups?.items[0]?.noteCode, "FGHJK");

    const combined = await getPaymentsDashboard(deps, {
      ...TEST_WINDOW,
      productsTable: { q: "no-existe", sort: "quantity", dir: "desc" },
      topupsTable: { q: "ABCDE", sort: "noteCode", dir: "asc" },
    });
    assert.ok(combined.ok);
    if (!combined.ok) return;
    const combinedQr = (combined.data.sections ?? []).find((s) => s.key === "qr_bob");
    assert.ok(combinedQr);
    assert.equal(combinedQr.table.q, "no-existe");
    assert.equal(combined.data.walletTopups?.table.q, "ABCDE");
    assert.equal(combined.data.walletTopups?.itemsTotal, 26);
  });
});

test("S4 vista: cada apartado renderiza solo su método; Binance además sus recargas", () => {
  const { AdminPaymentMethodView } = loadComponent(
    "src/features/admin/components/admin-payment-method-view.tsx",
  );
  const data = {
    days: 7,
    range: null,
    methods: [
      { methodCode: "binance_pay", paymentCount: 1, totalBob: "80.00" },
      { methodCode: "qr_bob", paymentCount: 2, totalBob: "50.00" },
      { methodCode: "wallet", paymentCount: 0, totalBob: "0.00" },
    ],
    walletTopups: {
      count: 1,
      totalBob: "40.00",
      itemsTotal: 1,
      page: 1,
      pageSize: 25,
      table: { q: "", sort: null, dir: "asc", facets: {}, cols: null },
      items: [
        {
          topupId: "t1",
          noteCode: "ABCDE",
          amountBob: "40.00",
          baseUsdt: "5.75",
          status: "confirmed",
          confirmedAt: "1999-05-05T12:00:00Z",
        },
      ],
    },
    sections: [
      {
        key: "binance_pay",
        methodCode: "binance_pay",
        title: "Binance Pay",
        paymentCount: 1,
        totalBob: "80.00",
        productsTotal: 1,
        page: 1,
        pageSize: 25,
        table: { q: "", sort: null, dir: "asc", facets: {}, cols: null },
        products: [
          {
            variantId: "v1",
            productTitle: "Producto Binance",
            variantName: "Estándar",
            methodCode: "binance_pay",
            quantity: 1,
            revenueBob: "80.00",
            costBob: "30.00",
            profitBob: "50.00",
          },
        ],
      },
      {
        key: "qr_bob",
        methodCode: "qr_bob",
        title: "QR Boliviano",
        paymentCount: 2,
        totalBob: "50.00",
        productsTotal: 30,
        page: 2,
        pageSize: 25,
        table: { q: "", sort: null, dir: "asc", facets: {}, cols: null },
        products: [
          {
            variantId: "v2",
            productTitle: "Producto QR",
            variantName: "Estándar",
            methodCode: "qr_bob",
            quantity: 1,
            revenueBob: "50.00",
            costBob: "20.00",
            profitBob: "30.00",
          },
        ],
      },
      {
        key: "wallet",
        methodCode: "wallet",
        title: "Saldo de la tienda",
        paymentCount: 0,
        totalBob: "0.00",
        productsTotal: 0,
        page: 1,
        pageSize: 25,
        table: { q: "", sort: null, dir: "asc", facets: {}, cols: null },
        products: [],
      },
    ],
    products: [],
    productsTotal: 31,
    page: 1,
    pageSize: 25,
  };

  const [binanceSection, qrSection, walletSection] = data.sections;
  const binanceHtml = renderToHtml(
    React.createElement(AdminPaymentMethodView, { data, section: binanceSection }),
  );
  assert.match(binanceHtml, /data-testid="admin-payments-section-binance_pay"/);
  assert.match(binanceHtml, /Producto Binance/);
  assert.match(binanceHtml, /Total cobrado: Bs 80,00/);
  assert.match(binanceHtml, /data-testid="admin-payments-topups-binance_pay"/);
  assert.match(binanceHtml, /Total recargado: Bs 40,00/);
  assert.match(binanceHtml, /ABCDE/);
  assert.doesNotMatch(binanceHtml, /Producto QR/);

  const qrHtml = renderToHtml(
    React.createElement(AdminPaymentMethodView, { data, section: qrSection }),
  );
  assert.match(qrHtml, /data-testid="admin-payments-section-qr_bob"/);
  assert.match(qrHtml, /Producto QR/);
  assert.match(qrHtml, /30 resultados · página 2 de 2/);
  assert.match(qrHtml, /aria-label="Paginación de la tabla"/);
  assert.match(qrHtml, /Buscar/);
  assert.match(qrHtml, /Columnas/);
  assert.match(qrHtml, /Costo/);
  assert.doesNotMatch(qrHtml, /admin-payments-topups-/);
  assert.doesNotMatch(qrHtml, /Producto Binance/);

  const walletHtml = renderToHtml(
    React.createElement(AdminPaymentMethodView, { data, section: walletSection }),
  );
  assert.match(walletHtml, /data-testid="admin-payments-section-wallet"/);
  assert.match(walletHtml, /Sin productos pagados con Saldo de la tienda/);
  assert.doesNotMatch(walletHtml, /Producto Binance/);
  assert.doesNotMatch(walletHtml, /admin-payments-topups-/);
});

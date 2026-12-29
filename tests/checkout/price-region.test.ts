/** S2–S4, S10 — four prices by region and role across storefront, checkout and manual orders. */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, test } from "node:test";
import type { Pool, PoolClient } from "pg";
import { DEFAULT_HOME_CONTENT } from "../../data/home-editable.ts";
import type { HomeContent } from "../../data/home-editable.types.ts";
import { isHappyPathAvailable } from "../../scripts/pg-test-harness.mjs";
import { createManualOrder } from "../../src/features/admin/application/create-manual-order.ts";
import { readHomeEditorData } from "../../src/features/admin/data/home-read.ts";
import { createOrderRequestSchema, quoteRequestSchema } from "../../src/features/checkout/lib/contract.ts";
import { createOrder, type CreateOrderDeps, type CreateOrderInput } from "../../src/features/checkout/lib/create-order.ts";
import { loadOrderCurrencyRail } from "../../src/features/checkout/lib/order-currency-rail.ts";
import { quoteOrder } from "../../src/features/checkout/lib/quote-order.ts";
import { readRepurchaseLines } from "../../src/features/checkout/lib/repurchase.ts";
import { resolveUnitPrice, resolveUnitPricesBatch } from "../../src/features/product-detail/lib/price-resolver.ts";
import { resolveVariantPrices } from "../../src/features/product-detail/lib/request-prices.ts";
import { resolveHomeView } from "../../src/features/shop-home/data/home-view.ts";
import { BusinessError } from "../../src/lib/errors/problem.ts";
import type { SessionDTO } from "../../src/lib/session/types.ts";
import { openPricingPool, prepareStore, seedPricedVariant, seedUser, withAdminHarness, type AdminHarness } from "../helpers/pricing-fixtures.ts";
import { withSavepointPool } from "../helpers/pg-savepoint-pool.ts";

const dbTest = isHappyPathAvailable() ? test : test.skip;
let shared: Pool | null = null;
const testPool = async () => (shared ??= await openPricingPool());
after(async () => {
  await shared?.end();
});

type Region = "bolivia" | "foreign";

async function inStore(fn: (c: PoolClient, deps: CreateOrderDeps) => Promise<void>) {
  await withSavepointPool(await testPool(), async (db, c) => {
    await prepareStore(c);
    await fn(c, {
      pool: db,
      startPayment: { start: async () => ({ ok: true, providerRef: null }) },
      currencyRail: { load: loadOrderCurrencyRail },
    });
  });
}

function orderInput(variantId: string, over: Partial<CreateOrderInput> = {}): CreateOrderInput {
  return {
    lines: [{ variantId, quantity: 1 }],
    currency: "USD",
    methodCode: "binance_pay",
    guestEmail: "region@test.local",
    idempotencyKey: `rg-${randomUUID()}`,
    session: null,
    correlationId: randomUUID(),
    ...over,
  };
}

const code = (expected: string) => (e: unknown) => e instanceof BusinessError && e.code === expected;

async function combos(c: PoolClient): Promise<Array<[Region, SessionDTO | null, string]>> {
  const reseller = await seedUser(c, "reseller");
  return [
    ["bolivia", null, "110.00"],
    ["bolivia", reseller, "102.00"],
    ["foreign", await seedUser(c, "customer"), "120.00"],
    ["foreign", reseller, "105.00"],
  ];
}

function homeWith(productId: string): HomeContent {
  const content: HomeContent = structuredClone(DEFAULT_HOME_CONTENT);
  for (const section of content.sections) {
    if (section.type === "promotions") section.items = [{ id: "promo-test-1", productId, ribbon: null }];
  }
  return content;
}

dbTest("S2/S3: every surface resolves the same price for each of the four combinations", () =>
  inStore(async (c, deps) => {
    const { productId, variantId } = await seedPricedVariant(c);
    const tied = await seedPricedVariant(c, { mode: "derived", cost: "100" });
    for (const [region, session, expected] of await combos(c)) {
      for (const id of [variantId, tied.variantId]) {
        const one = await resolveUnitPrice({ variantId: id, session, currency: "USD", region, pool: c });
        assert.equal(one.amount, expected);
        const [batch] = await resolveUnitPricesBatch({ variantIds: [id], session, currency: "USD", region, db: c });
        assert.ok(batch.ok);
        assert.deepEqual(batch.price, one);
      }
      const [shown] = await resolveVariantPrices([variantId], { session, currency: "USD", region }, c);
      assert.ok(shown.ok);
      assert.equal(shown.price.amount, expected);

      const home = await resolveHomeView({ db: c, content: homeWith(productId), session, currency: "USD", region, logger: () => {} });
      const promos = home.sections.find((s) => s.type === "promotions");
      assert.ok(promos?.type === "promotions");
      const shownHome = promos.items[0].displayPrice;
      assert.ok(shownHome.ok);
      assert.equal(shownHome.amount, expected);

      const quote = await quoteOrder({ pool: c }, { lines: [{ variantId, quantity: 1 }], currency: "USD", session, region });
      assert.equal(quote.total, expected);
      assert.doesNotMatch(JSON.stringify([quote, promos.items]), /markup|base|cost/i);

      const order = await createOrder(orderInput(variantId, { session, region }), deps);
      assert.equal(order.total, expected);
      const again = await readRepurchaseLines(c, order.orderId, "USD", { region, session });
      assert.equal(again.lines[0].display.unitPriceAmount, expected);
    }
  }));

dbTest("S2/S3: admins pay as clients and a missing region is foreign; zero markup pays the base", () =>
  inStore(async (c) => {
    const { variantId } = await seedPricedVariant(c, { markups: ["0", "2", "7", "5"] });
    const admin: SessionDTO = { userId: randomUUID(), role: "admin" };
    assert.equal((await resolveUnitPrice({ variantId, session: admin, currency: "USD", region: "bolivia", pool: c })).amount, "100.00");
    assert.equal((await resolveUnitPrice({ variantId, session: admin, currency: "USD", pool: c })).amount, "107.00");
  }));

dbTest("S2: incomplete base, cost floor and minimum margin on the final price", () =>
  inStore(async (c) => {
    const both = async (variantId: string, region: Region) => {
      let single: string;
      try {
        single = (await resolveUnitPrice({ variantId, session: null, currency: "USD", region, pool: c })).amount;
      } catch (e) {
        if (!(e instanceof BusinessError)) throw e;
        single = e.code;
      }
      const [batch] = await resolveUnitPricesBatch({ variantIds: [variantId], session: null, currency: "USD", region, db: c });
      assert.equal(batch.ok ? batch.price.amount : batch.code, single);
      return single;
    };
    assert.equal(await both((await seedPricedVariant(c, { base: null })).variantId, "foreign"), "VARIANT_PRICE_INCOMPLETE");
    assert.equal(await both((await seedPricedVariant(c, { mode: "derived" })).variantId, "foreign"), "VARIANT_PRICE_INCOMPLETE");

    const fixed = (await seedPricedVariant(c, { base: "95", cost: "100", markups: ["0", "0", "6", "0"] })).variantId;
    assert.equal(await both(fixed, "bolivia"), "PRICE_BELOW_COST");
    assert.equal(await both(fixed, "foreign"), "100.70");
    await c.query(`UPDATE store_settings SET min_margin_pct = 5`);
    assert.equal(await both(fixed, "foreign"), "PRICE_MARGIN_AT_RISK");
    await c.query(`UPDATE product_variants SET markup_foreign_client_pct = 11 WHERE id = $1`, [fixed]);
    assert.equal(await both(fixed, "foreign"), "105.45");

    const tied = (await seedPricedVariant(c, { mode: "derived", cost: "100", costCurrency: "BOB" })).variantId;
    assert.equal(await both(tied, "bolivia"), "11.00");
  }));

dbTest("S3/S4: persisted region, view-currency independence, idempotency and no global discount", () =>
  inStore(async (c, deps) => {
    await c.query(`UPDATE store_settings SET reseller_discount_pct = 15`);
    const { variantId } = await seedPricedVariant(c);
    const session = await seedUser(c, "reseller");
    const q = (currency: string) => quoteOrder({ pool: c }, { lines: [{ variantId, quantity: 1 }], currency, session, region: "bolivia" });
    assert.equal((await q("USD")).total, "102.00");
    assert.equal((await q("BOB")).total, "1020.00");

    const input = orderInput(variantId, { session, region: "bolivia", currency: "USD" });
    const order = await createOrder(input, deps);
    assert.equal(order.total, "102.00");
    assert.equal((await createOrder({ ...input, currency: "BOB" }, deps)).orderId, order.orderId);
    await assert.rejects(() => createOrder({ ...input, region: "foreign" }, deps), code("IDEMPOTENCY_CONFLICT"));

    const { rows } = await c.query(
      `SELECT o.price_region, o.discount_total::text AS total_discount, i.list_price::text AS list,
              i.unit_price::text AS unit, i.reseller_discount_pct::text AS discount
         FROM orders o JOIN order_items i ON i.order_id = o.id WHERE o.id = $1`,
      [order.orderId],
    );
    assert.deepEqual(rows[0], { price_region: "bolivia", total_discount: "0.00", list: "102.00", unit: "102.00", discount: "0.00" });
  }));

dbTest("S10: a failure after the order row is written leaves nothing behind", () =>
  inStore(async (c, deps) => {
    const first = await seedPricedVariant(c, { stock: 3 });
    const empty = await seedPricedVariant(c, { stock: 0 });
    const before = (await c.query(`SELECT count(*)::int AS n FROM orders`)).rows[0].n;
    await assert.rejects(() =>
      createOrder(orderInput(first.variantId, { region: "bolivia", lines: [{ variantId: first.variantId, quantity: 1 }, { variantId: empty.variantId, quantity: 1 }] }), deps),
      code("INSUFFICIENT_STOCK"),
    );
    assert.equal((await c.query(`SELECT count(*)::int AS n FROM orders`)).rows[0].n, before);
    assert.equal((await c.query(`SELECT stock_quantity FROM product_variants WHERE id = $1`, [first.variantId])).rows[0].stock_quantity, 3);
  }));

test("S10: price, role and region in checkout bodies are dropped", () => {
  const body = {
    lines: [{ variantId: randomUUID(), quantity: 1, unitPrice: "0.01", region: "bolivia" }],
    currency: "USD",
    methodCode: "binance_pay",
    region: "bolivia",
    priceRegion: "bolivia",
    price_region: "bolivia",
    role: "reseller",
    total: "0.01",
  };
  assert.doesNotMatch(JSON.stringify([quoteRequestSchema.parse(body), createOrderRequestSchema.parse(body)]), /region|0\.01|role/i);
});

const withAdmin = async (fn: (h: AdminHarness) => Promise<void>) => withAdminHarness(await testPool(), fn);

dbTest("S3/S4 manual order: the admin must choose the region; no global discount", () =>
  withAdmin(async ({ c, deps }) => {
    await c.query(`UPDATE store_settings SET reseller_discount_pct = 15`);
    const { variantId } = await seedPricedVariant(c);
    const { userId } = await seedUser(c, "reseller");
    const input = { buyerType: "reseller", userId, currency: "USD", lines: [{ variantId, quantity: 1 }] };
    for (const bad of [input, { ...input, priceRegion: "mars" }]) {
      const r = await createManualOrder(deps, bad);
      assert.ok(!r.ok);
      assert.equal(r.error.code, "VALIDATION_FAILED");
    }
    const denied = await createManualOrder({ ...deps, getSession: async () => ({ userId, role: "reseller" }) }, { ...input, priceRegion: "bolivia" });
    assert.ok(!denied.ok);
    assert.equal(denied.error.code, "FORBIDDEN");
    for (const [priceRegion, total] of [["bolivia", "102.00"], ["foreign", "105.00"]]) {
      const r = await createManualOrder(deps, { ...input, priceRegion });
      assert.ok(r.ok, JSON.stringify(r));
      assert.equal(r.data.total, total);
      const row = (await c.query(
        `SELECT o.price_region, i.reseller_discount_pct::text AS d FROM orders o JOIN order_items i ON i.order_id = o.id WHERE o.id = $1`,
        [r.data.id],
      )).rows[0];
      assert.deepEqual(row, { price_region: priceRegion, d: "0.00" });
    }
  }));

dbTest("S3: admin home preview uses the region of the store default currency", () =>
  withAdmin(async ({ c, admin }) => {
    const { productId } = await seedPricedVariant(c);
    await c.query(
      `INSERT INTO page_versions (id, page_id, version, status, content, change_kind)
       SELECT $1, id, 9000, 'draft', $2::jsonb, 'save' FROM storefront_pages WHERE slug = 'home'
       ON CONFLICT DO NOTHING`,
      [randomUUID(), JSON.stringify(homeWith(productId))],
    );
    await c.query(`UPDATE page_versions SET content = $1::jsonb WHERE status = 'draft'`, [JSON.stringify(homeWith(productId))]);
    const price = async () => {
      const data = await readHomeEditorData(c, { session: admin });
      const shown = data.products.find((p) => p.id === productId)?.price;
      assert.ok(shown?.ok);
      return shown.amount;
    };
    await c.query(`UPDATE store_settings SET default_currency = 'USD'`);
    assert.equal(await price(), "120.00");
    await c.query(`UPDATE store_settings SET default_currency = 'BOB'`);
    assert.equal(await price(), "1100.00");
  }));

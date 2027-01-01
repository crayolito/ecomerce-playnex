/**
 * Safety net: products created through the admin stay buyable, from the quote to the delivery.
 * Pricing goes in as `{ baseUsd, markups }` and only observable effects are asserted, never how the
 * base or the cost is stored. Real database.
 */
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { after, test } from "node:test";
import type { Pool, PoolClient } from "pg";
import { isHappyPathAvailable } from "../../scripts/pg-test-harness.mjs";
import type { ActionResult } from "../../src/features/admin/data/admin-mutation.ts";
import { catalogCommands } from "../../src/features/admin/data/catalog-admin-commands.ts";
import { createProduct, createVariant } from "../../src/features/admin/data/catalog-admin-ops.ts";
import { productCreateSchema, variantCreateSchema } from "../../src/features/admin/data/catalog-schemas.ts";
import {
  createOrder,
  type CreateOrderDeps,
  type CreateOrderInput,
  type CreateOrderResult,
} from "../../src/features/checkout/lib/create-order.ts";
import { loadOrderCurrencyRail } from "../../src/features/checkout/lib/order-currency-rail.ts";
import { quoteOrder } from "../../src/features/checkout/lib/quote-order.ts";
import { consumeRelease } from "../../src/features/entrega/application/consume-release.ts";
import { getOrderDeliveryView } from "../../src/features/entrega/application/get-order-delivery-view.ts";
import { confirmPayment } from "../../src/features/payments/lib/confirm-payment.ts";
import { createPayment } from "../../src/features/payments/lib/create-payment.ts";
import { queryProductShell } from "../../src/features/product-detail/lib/product-queries.ts";
import type { PriceMarkupsInput } from "../../src/lib/currency/region-pricing.ts";
import { INSUFFICIENT_STOCK, VARIANT_UNAVAILABLE } from "../../src/lib/errors/codes.ts";
import { BusinessError } from "../../src/lib/errors/problem.ts";
import { openPricingPool, seedUser, withAdminHarness, type AdminHarness } from "../helpers/pricing-fixtures.ts";

process.env.PLAYNEX_DATA_KEYRING = Buffer.concat([Buffer.from([1]), Buffer.from([1]), randomBytes(32)]).toString("base64");

const dbTest = isHappyPathAvailable() ? test : test.skip;
let shared: Pool | null = null;
const testPool = async () => (shared ??= await openPricingPool());
after(async () => {
  await shared?.end();
});
const withAdmin = async (fn: (h: AdminHarness) => Promise<void>) => withAdminHarness(await testPool(), fn);

type PoolType = "account_pool" | "code_pool";
type Created = { productId: string; variantId: string; slug: string };

const PLAYER_FIELD = { key: "player_id", label: "ID de jugador", required: true, type: "text" };
const PLAYER = { player_id: "player-1" };
const ACCOUNT_CREDENTIALS = "Correo,Contraseña\nbuyer-account@test.local,s3cret-pass";

function okData<T>(result: ActionResult<T>): T {
  if (!result.ok) assert.fail(JSON.stringify(result));
  return result.data;
}

const hasCode = (expected: string) => (error: unknown) => error instanceof BusinessError && error.code === expected;

function productInput(manualFulfillmentType: PoolType | "manual_topup", extra: Record<string, unknown>) {
  const slug = `buy-${randomUUID().slice(0, 8)}`;
  return { title: `Prod ${slug}`, slug, status: "active", manualFulfillmentType, ...extra };
}

function pricing(baseUsd = "10", markups: PriceMarkupsInput = {}) {
  return { baseUsd, markups };
}

async function onlyVariantId(h: AdminHarness, productId: string): Promise<string> {
  const variants = okData(await catalogCommands(h.deps).listVariants({ productId }));
  assert.equal(variants.length, 1);
  return variants[0].id;
}

/** Single place that creates an `own_stock` product; its credentials go in the same request. */
async function createImmediateProduct(h: AdminHarness, type: PoolType, credentials: string): Promise<Created> {
  const input = productInput(type, {
    initialVariant: { fulfillmentType: "own_stock", pricing: pricing(), stockText: credentials },
  });
  const productId = String(okData(await catalogCommands(h.deps).createProduct(input)).id);
  return { productId, variantId: await onlyVariantId(h, productId), slug: input.slug };
}

async function createManualProduct(h: AdminHarness, type: PoolType, markups?: PriceMarkupsInput): Promise<Created> {
  const input = productInput(type, { initialVariant: { fulfillmentType: "manual_chat", pricing: pricing("10", markups) } });
  const productId = String(okData(await catalogCommands(h.deps).createProduct(input)).id);
  return { productId, variantId: await onlyVariantId(h, productId), slug: input.slug };
}

async function createTopup(h: AdminHarness): Promise<{ productId: string; slug: string }> {
  const input = productInput("manual_topup", { inputSchema: [PLAYER_FIELD] });
  return { productId: String(okData(await catalogCommands(h.deps).createProduct(input)).id), slug: input.slug };
}

async function addTopupVariant(h: AdminHarness, productId: string, name: string, price = pricing()): Promise<string> {
  return String(okData(await catalogCommands(h.deps).createVariant({ productId, name, pricing: price })).id);
}

async function setEnabled(h: AdminHarness, variantId: string, isEnabled: boolean): Promise<void> {
  okData(await catalogCommands(h.deps).updateVariant({ id: variantId, isEnabled }));
}

async function unitCounts(h: AdminHarness, { productId }: Created) {
  const [row] = okData(await catalogCommands(h.deps).listVariants({ productId }));
  return { available: row.availableUnits, reserved: row.reservedUnits, delivered: row.deliveredUnits };
}

function buy(
  pool: CreateOrderDeps["pool"],
  lines: CreateOrderInput["lines"],
  over: Partial<CreateOrderInput> = {},
): Promise<CreateOrderResult> {
  return createOrder(
    {
      lines,
      currency: "USD",
      methodCode: "binance_pay",
      guestEmail: `buy-${randomUUID()}@test.local`,
      idempotencyKey: `buy-${randomUUID()}`,
      session: null,
      correlationId: randomUUID(),
      ...over,
    },
    {
      pool,
      startPayment: { start: async () => ({ ok: true, providerRef: null }) },
      currencyRail: { load: loadOrderCurrencyRail },
    },
  );
}

async function pay(c: PoolClient, order: CreateOrderResult): Promise<void> {
  const payment = await createPayment(c, {
    orderId: order.orderId,
    methodCode: "binance_pay",
    quotedAmount: order.total,
    quotedCurrency: order.currency,
    userId: null,
    expiresAt: order.expiresAt,
    correlationId: randomUUID(),
  });
  const confirmed = await confirmPayment(c, { paymentId: payment.paymentId, amountReceived: order.total });
  assert.equal(confirmed.outcome, "confirmed");
}

async function orderLines(c: PoolClient, orderId: string) {
  const { rows } = await c.query<{ variant_id: string; unit_price: string; line_total: string; fulfillment_status: string }>(
    `SELECT variant_id, unit_price::text, line_total::text, fulfillment_status FROM order_items WHERE order_id = $1`,
    [orderId],
  );
  return new Map(rows.map(({ variant_id, ...line }) => [variant_id, line]));
}

/** Quote, order, payment and release of one unit; returns what the buyer sees with the order token. */
async function buyAndReceiveOne(h: AdminHarness, product: Created, loadedUnits: number) {
  const lines = [{ variantId: product.variantId, quantity: 1 }];
  const quote = await quoteOrder({ pool: h.c }, { lines, currency: "USD", session: null });
  assert.equal(quote.total, "10.00");

  const order = await buy(h.db, lines);
  assert.equal(order.total, quote.total);
  assert.deepEqual(await unitCounts(h, product), { available: loadedUnits - 1, reserved: 1, delivered: 0 });
  const unpaid = await getOrderDeliveryView({ token: order.accessToken }, h.c);
  assert.equal(unpaid.items[0].content, null, "nothing is revealed before the payment");

  await pay(h.c, order);
  assert.equal((await consumeRelease(h.c, { payload: { orderId: order.orderId, via: "test" } })).delivered, 1);
  assert.deepEqual(await unitCounts(h, product), { available: loadedUnits - 1, reserved: 0, delivered: 1 });

  const view = await getOrderDeliveryView({ token: order.accessToken }, h.c);
  assert.equal(view.status, "completed");
  assert.equal(view.items.length, 1);
  assert.equal(view.items[0].fulfillmentStatus, "delivered");
  assert.equal(view.items[0].hideVariant, true);
  return view.items[0].content;
}

dbTest("S1: an Immediate code created by the admin is quoted, bought, reserved and delivered", () =>
  withAdmin(async (h) => {
    const code = "CODE-AAA-1";
    const product = await createImmediateProduct(h, "code_pool", code);
    await setEnabled(h, product.variantId, true);
    const content = await buyAndReceiveOne(h, product, 1);
    assert.equal(content?.length, 1);
    assert.equal(content[0].label, "Código");
    assert.equal(content[0].value, code);
  }));

dbTest("S1: an Immediate account created by the admin reaches the buyer as Correo and Contraseña", () =>
  withAdmin(async (h) => {
    const product = await createImmediateProduct(h, "account_pool", ACCOUNT_CREDENTIALS);
    await setEnabled(h, product.variantId, true);
    assert.deepEqual(await buyAndReceiveOne(h, product, 1), [
      { label: "Correo", value: "buyer-account@test.local" },
      { label: "Contraseña", value: "s3cret-pass" },
    ]);
    await assert.rejects(
      buy(h.db, [{ variantId: product.variantId, quantity: 1 }]),
      hasCode(VARIANT_UNAVAILABLE),
    );
  }));

dbTest("S1/S4: a Manual account sells without a stock limit and waits for the manual delivery", () =>
  withAdmin(async (h) => {
    const product = await createManualProduct(h, "account_pool");
    await setEnabled(h, product.variantId, true);
    for (const quantity of [3, 5]) {
      const order = await buy(h.db, [{ variantId: product.variantId, quantity }]);
      await pay(h.c, order);
      const released = await consumeRelease(h.c, { payload: { orderId: order.orderId, via: "test" } });
      assert.deepEqual([released.awaitingManual, released.delivered, released.failed], [1, 0, 0]);
      const view = await getOrderDeliveryView({ token: order.accessToken }, h.c);
      assert.equal(view.status, "fulfilling");
      assert.equal(view.items[0].fulfillmentStatus, "awaiting_manual");
      assert.equal(view.items[0].content, null);
    }
    const page = await queryProductShell(h.c, product.slug, undefined);
    assert.equal(page?.shell.variants[0].isAvailable, true, "still on sale after both orders");
  }));

dbTest("S1/S6: each top-up line charges the price of its own variant", () =>
  withAdmin(async (h) => {
    const { productId } = await createTopup(h);
    const small = await addTopupVariant(h, productId, "100 gems", pricing("10", { foreignClient: "10" }));
    const large = await addTopupVariant(h, productId, "500 gems", pricing("42.50", { foreignClient: "20" }));
    await setEnabled(h, small, true);
    await setEnabled(h, large, true);
    const lines = [
      { variantId: small, quantity: 2, inputData: PLAYER },
      { variantId: large, quantity: 1, inputData: PLAYER },
    ];
    const quote = await quoteOrder({ pool: h.c }, { lines, currency: "USD", session: null });
    const order = await buy(h.db, lines);
    assert.deepEqual([quote.total, order.total], ["73.00", "73.00"]);
    const charged = await orderLines(h.c, order.orderId);
    assert.deepEqual(charged.get(small), { unit_price: "11.00", line_total: "22.00", fulfillment_status: "reserved" });
    assert.deepEqual(charged.get(large), { unit_price: "51.00", line_total: "51.00", fulfillment_status: "reserved" });
  }));

dbTest("S1: the order charges base x (1 + pct/100) for each region and role; 0% sells at the base", () =>
  withAdmin(async (h) => {
    okData(await catalogCommands(h.deps).updateSettings({ minMarginPct: "25" }));
    const { variantId } = await createManualProduct(h, "code_pool", {
      boliviaClient: "15.5",
      foreignClient: "33.33",
      boliviaReseller: "0",
      foreignReseller: "7.25",
    });
    await setEnabled(h, variantId, true);
    const reseller = await seedUser(h.c, "reseller");
    const lines = [{ variantId, quantity: 1 }];
    const cases = [
      { region: "bolivia", session: null, expected: "11.55" },
      { region: "foreign", session: null, expected: "13.33" },
      { region: "bolivia", session: reseller, expected: "10.00" },
      // 10.725 rounds half up.
      { region: "foreign", session: reseller, expected: "10.73" },
    ] as const;
    for (const { region, session, expected } of cases) {
      const quote = await quoteOrder({ pool: h.c }, { lines, currency: "USD", session, region });
      const order = await buy(h.db, lines, { session, region });
      assert.deepEqual([quote.total, order.total], [expected, expected]);
      assert.equal((await orderLines(h.c, order.orderId)).get(variantId)?.unit_price, expected);
    }
  }));

dbTest("S4/S6: a variant cannot be bought until the admin enables it, nor after disabling it", () =>
  withAdmin(async (h) => {
    const topup = await createTopup(h);
    const products = [
      { ...(await createImmediateProduct(h, "code_pool", "CODE-OFF-1")), inputData: {} },
      { ...(await createManualProduct(h, "account_pool")), inputData: {} },
      { ...topup, variantId: await addTopupVariant(h, topup.productId, "100 gems"), inputData: PLAYER },
    ];
    for (const { variantId, slug, inputData } of products) {
      const lines = [{ variantId, quantity: 1, inputData }];
      const assertNotForSale = async () => {
        const quote = await quoteOrder({ pool: h.c }, { lines, currency: "USD", session: null });
        assert.deepEqual(quote.lines, [{ variantId, status: "unavailable", code: VARIANT_UNAVAILABLE }]);
        await assert.rejects(buy(h.db, lines), hasCode(VARIANT_UNAVAILABLE));
        assert.equal(await queryProductShell(h.c, slug, undefined), null);
      };
      await assertNotForSale();
      await setEnabled(h, variantId, true);
      assert.equal((await buy(h.db, lines)).total, "10.00");
      await setEnabled(h, variantId, false);
      await assertNotForSale();
    }
  }));

dbTest("S4/S5: unit variants stay hidden, reorder picks the first by position and a manipulated variantId is ignored", () =>
  withAdmin(async (h) => {
    const product = await createImmediateProduct(h, "code_pool", "CODE-FIRST");
    const second = String(
      okData(
        await catalogCommands(h.deps).createVariant({
          productId: product.productId,
          name: "Copia interna",
          fulfillmentType: "own_stock",
          pricing: pricing("25"),
          stockText: "CODE-SECOND",
        }),
      ).id,
    );
    await setEnabled(h, product.variantId, true);
    await setEnabled(h, second, true);

    const firstPage = await queryProductShell(h.c, product.slug, undefined);
    assert.equal(firstPage?.shell.hideVariant, true);
    assert.deepEqual(firstPage?.shell.variants.map((variant) => variant.id), [product.variantId]);
    assert.equal(okData(await catalogCommands(h.deps).listVariants({ productId: product.productId })).length, 2);

    okData(
      await catalogCommands(h.deps).reorderVariants({
        productId: product.productId,
        variantIds: [second, product.variantId],
      }),
    );
    const reordered = await queryProductShell(h.c, product.slug, undefined);
    assert.deepEqual(reordered?.shell.variants.map((variant) => variant.id), [second]);

    // The buyer cannot pick the cheaper first variant by manipulating variantId.
    const charged = await buy(h.db, [{ variantId: product.variantId, quantity: 1 }]);
    assert.equal(charged.total, "25.00");
    const lines = await orderLines(h.c, charged.orderId);
    assert.deepEqual(lines.get(second), {
      unit_price: "25.00",
      line_total: "25.00",
      fulfillment_status: "reserved",
    });
    assert.equal(lines.has(product.variantId), false);

    // The reordered first variant ran out: the next available one takes over.
    const fallback = await buy(h.db, [{ variantId: second, quantity: 1 }]);
    assert.equal(fallback.total, "10.00");
    assert.equal((await orderLines(h.c, fallback.orderId)).get(product.variantId)?.unit_price, "10.00");
  }));

dbTest("S4/S6: the product page hides the variant of accounts and codes and shows the top-up ones", () =>
  withAdmin(async (h) => {
    const pools = [
      await createImmediateProduct(h, "account_pool", ACCOUNT_CREDENTIALS),
      await createImmediateProduct(h, "code_pool", "CODE-PAGE-1"),
      await createManualProduct(h, "account_pool"),
      await createManualProduct(h, "code_pool"),
    ];
    for (const { variantId, slug } of pools) {
      await setEnabled(h, variantId, true);
      const page = await queryProductShell(h.c, slug, undefined);
      assert.equal(page?.shell.hideVariant, true);
      assert.deepEqual(page.shell.variants.map((v) => [v.id, v.isAvailable]), [[variantId, true]]);
    }

    const { productId, slug } = await createTopup(h);
    const names = ["100 gems", "500 gems"];
    for (const [index, name] of names.entries()) {
      await setEnabled(h, await addTopupVariant(h, productId, name), true);
      const page = await queryProductShell(h.c, slug, undefined);
      assert.ok(page);
      assert.equal(page.shell.hideVariant, undefined);
      assert.deepEqual(page.shell.variants.map((v) => v.name), names.slice(0, index + 1));
      assert.deepEqual(page.shell.requiredFields?.map((field) => field.id), [PLAYER_FIELD.key]);
    }
  }));

/**
 * Needs committed rows and separate connections. It runs the operations behind the admin commands
 * because the commands also write `audit_log`, which is append-only and would pin its admin user.
 * The own_stock variant of this race is S10 in create-order.test.ts.
 */
dbTest("S1/S8: two parallel purchases of the last top-up unit give one order and one INSUFFICIENT_STOCK", async () => {
  const pool = await testPool();
  const setup = await pool.connect();
  let productId = "";
  let variantId = "";
  let railWasEnabled = false;
  try {
    await setup.query("BEGIN");
    const rail = await setup.query<{ is_enabled: boolean }>(
      `SELECT is_enabled FROM payment_methods WHERE code = 'binance_pay' FOR UPDATE`,
    );
    railWasEnabled = rail.rows[0].is_enabled;
    await setup.query(`UPDATE payment_methods SET is_enabled = true WHERE code = 'binance_pay'`);
    const product = productCreateSchema.parse(productInput("manual_topup", { inputSchema: [PLAYER_FIELD] }));
    productId = String((await createProduct(setup, product)).data.id);
    const variant = variantCreateSchema.parse({ productId, name: "Last one", isEnabled: true, stockQuantity: 1, pricing: pricing() });
    variantId = String((await createVariant(setup, variant)).data.id);
    await setup.query("COMMIT");
  } catch (error) {
    await setup.query("ROLLBACK");
    throw error;
  } finally {
    setup.release();
  }

  const keys = [`buy-race-${randomUUID()}`, `buy-race-${randomUUID()}`];
  const ordersOfVariant = async () =>
    (await pool.query<{ order_id: string }>(`SELECT order_id FROM order_items WHERE variant_id = $1`, [variantId])).rows.map(
      (row) => row.order_id,
    );
  try {
    const settled = await Promise.allSettled(
      keys.map((idempotencyKey) => buy(pool, [{ variantId, quantity: 1, inputData: PLAYER }], { idempotencyKey })),
    );
    const won = settled.flatMap((result) => (result.status === "fulfilled" ? [result.value.orderId] : []));
    const lost = settled.flatMap((result) => (result.status === "rejected" ? [result.reason] : []));
    assert.equal(won.length, 1);
    assert.equal(lost.length, 1);
    assert.ok(hasCode(INSUFFICIENT_STOCK)(lost[0]), String(lost[0]));
    assert.deepEqual(await ordersOfVariant(), won);
  } finally {
    const orderIds = await ordersOfVariant();
    await pool.query(`DELETE FROM jobs WHERE dedup_key = ANY($1::text[])`, [orderIds.map((id) => `order.expire:${id}`)]);
    await pool.query(`DELETE FROM order_items WHERE order_id = ANY($1::uuid[])`, [orderIds]);
    await pool.query(`DELETE FROM orders WHERE id = ANY($1::uuid[])`, [orderIds]);
    await pool.query(`DELETE FROM idempotency_keys WHERE scope = 'checkout.create_order' AND key = ANY($1::text[])`, [keys]);
    await pool.query(`DELETE FROM product_variants WHERE id = $1`, [variantId]);
    await pool.query(`DELETE FROM products WHERE id = $1`, [productId]);
    await pool.query(`UPDATE payment_methods SET is_enabled = $1 WHERE code = 'binance_pay'`, [railWasEnabled]);
  }
});

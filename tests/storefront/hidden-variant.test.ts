/** S7/S8 — buyers do not see the internal variant of admin Accounts and Codes; mixed orders keep per-item status. */
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { after, test } from "node:test";
import type { Pool, PoolClient } from "pg";
import { loadComponent, renderToHtml, React } from "../home-editable/render-helper.mjs";
import { productDetailMocks } from "../../data/product-detail.ts";
import type { Product, Variant } from "../../data/product-detail.types.ts";
import { isHappyPathAvailable } from "../../scripts/pg-test-harness.mjs";
import { emptyCart, readCartState, type CartDisplay } from "../../src/features/cart-view/lib/cart-state.ts";
import { toCartItemView } from "../../src/features/cart-view/lib/cart-view-model.ts";
import { loadOrderEmailData } from "../../src/features/checkout/lib/email/order-email-data.ts";
import { addRepurchaseLines } from "../../src/features/checkout/lib/repurchase-cart.ts";
import { parseRepurchaseResponse } from "../../src/features/checkout/lib/repurchase-contract.ts";
import { readRepurchaseLines } from "../../src/features/checkout/lib/repurchase.ts";
import { getOrderDeliveryView } from "../../src/features/entrega/application/get-order-delivery-view.ts";
import { queryProductShell } from "../../src/features/product-detail/lib/product-queries.ts";
import { loadAccountGiftcards } from "../../src/lib/account/queries/account-giftcards.ts";
import { loadAccountOrders } from "../../src/lib/account/queries/account-orders.ts";
import { formatMoney } from "../../src/lib/currency/money.ts";
import { withSavepointPool } from "../helpers/pg-savepoint-pool.ts";
import { openPricingPool, prepareStore, seedPricedVariant, seedUser } from "../helpers/pricing-fixtures.ts";

process.env.PLAYNEX_DATA_KEYRING = Buffer.concat([Buffer.from([1, 1]), randomBytes(32)]).toString("base64");
process.env.NEXT_PUBLIC_APP_URL = "http://localhost:3000";

const { ProductDetailClient } = loadComponent("src/features/product-detail/components/product-detail-client.tsx");
const { CartItem } = loadComponent("src/features/cart-view/components/cart-item.tsx");
const { OrderDeliverySection } = loadComponent("src/features/entrega/components/order-delivery-section.tsx");
const { GiftcardsList } = loadComponent("src/features/cuenta/components/giftcards-list.tsx");

const dbTest = isHappyPathAvailable() ? test : test.skip;
let shared: Pool | null = null;
after(async () => {
  await shared?.end();
});

async function inStore(fn: (c: PoolClient) => Promise<void>) {
  shared ??= await openPricingPool();
  await withSavepointPool(shared, async (_db, c) => {
    await prepareStore(c);
    await fn(c);
  });
}

type Kind = "account_pool" | "code_pool" | "manual_topup" | null;

/** Names are arbitrary on purpose: the rule follows the product type, never the «Estándar» text. */
async function seed(c: PoolClient, kind: Kind, opts: { provider?: boolean; name?: string } = {}) {
  const name = opts.name ?? "Interna-X";
  let providerVariantId: string | undefined;
  if (opts.provider) {
    providerVariantId = randomUUID();
    await c.query(`INSERT INTO provider_variants (id, provider, external_price_id, cost, is_active) VALUES ($1, 'zonamovie', $2, 1, true)`, [providerVariantId, `ext-${providerVariantId}`]);
  }
  const ids = await seedPricedVariant(c, providerVariantId ? { providerVariantId, cost: "1" } : {});
  const res = await c.query<{ slug: string }>(`UPDATE products SET manual_fulfillment_type = $2 WHERE id = $1 RETURNING slug`, [ids.productId, kind]);
  await c.query(`UPDATE product_variants SET name = $2 WHERE id = $1`, [ids.variantId, name]);
  return { ...ids, slug: res.rows[0].slug, name };
}

async function seedOrder(c: PoolClient, items: Array<{ title: string; variantId: string; status: string; type?: string }>) {
  const { userId } = await seedUser(c);
  const orderId = (await c.query<{ id: string }>(
    `INSERT INTO orders (user_id, buyer_type, status, currency, price_audience, fx_rate_to_bob, subtotal, total, paid_at)
     VALUES ($1, 'customer', 'fulfilling', 'USD', 'client', 10, 10, 10, now()) RETURNING id`, [userId])).rows[0].id;
  for (const [i, item] of items.entries()) {
    const id = (await c.query<{ id: string }>(
      `INSERT INTO order_items (order_id, variant_id, product_title, variant_name, fulfillment_type,
         quantity, list_price, unit_price, line_total, fulfillment_status, created_at)
       SELECT $1, v.id, $3, v.name, coalesce($4, v.fulfillment_type), 2, 5, 5, 10, $5, now() + make_interval(secs => $6)
         FROM product_variants v WHERE v.id = $2 RETURNING id`,
      [orderId, item.variantId, item.title, item.type ?? null, item.status, i])).rows[0].id;
    if (item.status === "delivered") {
      await c.query(`INSERT INTO deliveries (order_item_id, source, status, content_enc, delivered_at)
        VALUES ($1, 'own_stock', 'delivered', $2, now() - make_interval(secs => $3))`, [id, Buffer.from("opaque"), i + 1]);
    }
  }
  return { userId, orderId };
}

const flags = (items: ReadonlyArray<{ variantName: string; hideVariant?: boolean }>) =>
  items.map((item) => item.hideVariant ?? false);

async function orderFlags(c: PoolClient, order: { userId: string; orderId: string }) {
  const view = await getOrderDeliveryView({ orderId: order.orderId }, c);
  const [account] = (await loadAccountOrders(c, order.userId)).orders;
  const { giftcards } = await loadAccountGiftcards(c, order.userId);
  const email = await loadOrderEmailData(c, order.orderId);
  assert.ok(email);
  return { view: flags(view.items), account: flags(account.items), giftcards: flags(giftcards), email: flags(email.items) };
}

const base = productDetailMocks.products[0];
const variant: Variant = { id: "v-1", name: "Interna-X", price: { amount: "12.50", currency: "USD" }, stock: "available" };
function pdp(over: Partial<Product>): string {
  const product: Product = { ...base, requiredFields: [], serviceFeeCentavos: null, variants: [variant], ...over };
  return renderToHtml(React.createElement(ProductDetailClient, { product, relatedProducts: [] }));
}
const display: CartDisplay = { productId: "p", productTitle: "Prod", variantName: "Interna-X", imageUrl: "", unitPriceAmount: "10.00" };
const cartHtml = (d: CartDisplay, categoria?: string): string =>
  renderToHtml(React.createElement(CartItem, {
    item: { ...toCartItemView({ variantId: "v", quantity: 1, inputData: {}, display: d }, "k"), categoria },
    currency: "USD",
    readOnly: true,
  }));

dbTest("S7: the product query flags single-variant Accounts and Codes", () =>
  inStore(async (c) => {
    for (const kind of ["account_pool", "code_pool"] as const) {
      const found = await queryProductShell(c, (await seed(c, kind)).slug, undefined);
      assert.equal(found?.shell.hideVariant, true);
    }
  }));

test("S7: product page drops the selector, preselects the variant and shows price and availability", () => {
  const html = pdp({ hideVariant: true });
  assert.doesNotMatch(html, /Elige tu paquete|variant-grid|variant-card|variant-bottom-sheet|Interna-X/);
  assert.match(html, /En stock/);
  const price = formatMoney("12.50", "USD");
  assert.ok(html.includes(`data-testid="hidden-variant-price"`));
  assert.ok(html.slice(0, html.indexOf("purchase-box")).includes(price), "price above the description, on mobile too");
  assert.ok(html.slice(html.indexOf("purchase-bottom-bar")).includes(price));
  assert.doesNotMatch(html.slice(html.indexOf("purchase-bottom-bar")), /disabled=""[^>]*>Agregar al carrito/);
});

test("S7: a sold-out or unpriced product without selector still explains it", () => {
  const soldOut = pdp({ hideVariant: true, variants: [{ ...variant, stock: "out_of_stock" }] });
  assert.match(soldOut, /Agotado/);
  assert.match(soldOut.slice(soldOut.indexOf("purchase-bottom-bar")), /disabled=""[^>]*>Agregar al carrito/);
  const unpriced = pdp({ hideVariant: true, variants: [{ ...variant, price: null, priceErrorCode: "FX_RATE_MISSING" }] });
  assert.match(unpriced, /Precio no disponible por ahora/);
});

dbTest("S5: hidden Accounts/Codes keep the variant hidden and resolve the first available by position", () =>
  inStore(async (c) => {
    const { productId, slug, variantId } = await seed(c, "code_pool");
    const second = await c.query<{ id: string }>(
      `INSERT INTO product_variants (product_id, name, fulfillment_type, price_mode, list_price, is_enabled, position)
       VALUES ($1, 'Otra', 'manual_chat', 'fixed', 10, true, 1) RETURNING id`,
      [productId],
    );
    const firstPage = await queryProductShell(c, slug, undefined);
    assert.equal(firstPage?.shell.hideVariant, true);
    assert.deepEqual(firstPage?.shell.variants.map((v) => v.id), [variantId], "first available by position");

    // The first variant runs out: the page resolves the next available one, still hidden.
    await c.query(`UPDATE product_variants SET stock_quantity = 0 WHERE id = $1`, [variantId]);
    const nextPage = await queryProductShell(c, slug, undefined);
    assert.equal(nextPage?.shell.hideVariant, true);
    assert.deepEqual(nextPage?.shell.variants.map((v) => v.id), [second.rows[0].id]);
    assert.equal(nextPage?.shell.variants.length, 1);
  }));

test("S7: cart and checkout lines omit the hidden variant without dangling separators", () => {
  const html = cartHtml({ ...display, hideVariant: true });
  assert.match(html, /Prod/);
  assert.doesNotMatch(html, /Interna-X|text-sm text-muted"><\/p>/);
  const withCategory = cartHtml({ ...display, hideVariant: true }, "Cine");
  assert.match(withCategory, />Cine</);
});

dbTest("S7: repurchase carries the flag through the contract into stored carts", () =>
  inStore(async (c) => {
    const { variantId } = await seed(c, "account_pool");
    const { orderId } = await seedOrder(c, [{ title: "A", variantId, status: "delivered" }]);
    const parsed = parseRepurchaseResponse({ data: await readRepurchaseLines(c, orderId, "USD") });
    assert.ok(parsed);
    const stored = readCartState(JSON.stringify(addRepurchaseLines(emptyCart(), parsed.lines).state));
    assert.equal(stored.lines[0].display.hideVariant, true);
    assert.equal(stored.lines[0].display.variantName, "Interna-X");
  }));

dbTest("S7: order page, account orders, gift cards and email hide the variant; storage keeps it", () =>
  inStore(async (c) => {
    const a = await seed(c, "account_pool");
    const b = await seed(c, "code_pool");
    const order = await seedOrder(c, [
      { title: "A", variantId: a.variantId, status: "delivered" },
      { title: "B", variantId: b.variantId, status: "delivered", type: "own_stock" },
    ]);
    const both = [true, true];
    assert.deepEqual(await orderFlags(c, order), { view: both, account: both, giftcards: both, email: both });
    const rows = await c.query(`SELECT DISTINCT variant_name FROM order_items WHERE order_id = $1`, [order.orderId]);
    assert.deepEqual(rows.rows, [{ variant_name: "Interna-X" }]);
  }));

test("S7: the gift card label drops the separator with the variant", () => {
  const html: string = renderToHtml(React.createElement(GiftcardsList, {
    giftcards: [{ orderItemId: "g", productTitle: "G", variantName: "Interna-X", hideVariant: true, quantity: 3, deliveredAt: "2026-01-01T00:00:00Z" }],
  }));
  assert.doesNotMatch(html, /Interna-X|× 3/);
  assert.match(html, /Cantidad: 3/);
});

dbTest("S8: a mixed order shows each item's own status alongside hidden variants", () =>
  inStore(async (c) => {
    const [a, b, t] = [await seed(c, "code_pool"), await seed(c, "account_pool"), await seed(c, "manual_topup", { name: "100 gemas" })];
    const order = await seedOrder(c, [
      { title: "A", variantId: a.variantId, status: "delivered", type: "own_stock" },
      { title: "B", variantId: b.variantId, status: "awaiting_manual" },
      { title: "C", variantId: t.variantId, status: "failed", type: "provider_code" },
    ]);
    const view = await getOrderDeliveryView({ orderId: order.orderId }, c);
    const html: string = renderToHtml(React.createElement(OrderDeliverySection, { view }));
    assert.doesNotMatch(html, /Interna-X/);
    assert.match(html, /100 gemas/);
    for (const label of ["Entregado", "Entrega manual", "En revisión"]) assert.ok(html.includes(label), label);
    const [account] = (await loadAccountOrders(c, order.userId)).orders;
    assert.deepEqual(account.items.map((i) => i.fulfillmentStatus), ["delivered", "awaiting_manual", "failed"]);
  }));

dbTest("S7 preservation: topups, provider and untyped products keep their variant everywhere", () =>
  inStore(async (c) => {
    const kept = [
      await seed(c, "manual_topup", { name: "Estándar" }),
      await seed(c, null, { provider: true, name: "Estándar" }),
      await seed(c, "manual_topup", { provider: true, name: "Estándar" }),
      await seed(c, "code_pool", { provider: true, name: "Estándar" }),
      await seed(c, null, { name: "Estándar" }),
    ];
    for (const k of kept) {
      const found = await queryProductShell(c, k.slug, undefined);
      assert.ok(found);
      assert.equal("hideVariant" in found.shell, false);
    }
    const order = await seedOrder(c, kept.map((k, i) => ({ title: `K${i}`, variantId: k.variantId, status: "delivered" })));
    const none = kept.map(() => false);
    assert.deepEqual(await orderFlags(c, order), { view: none, account: none, giftcards: none, email: none });
    const again = await readRepurchaseLines(c, order.orderId, "USD");
    assert.equal(again.lines.length, kept.length);
    assert.ok(again.lines.every((l) => !("hideVariant" in l.display) && l.display.variantName === "Estándar"));
    assert.match(pdp({}), /Elige tu paquete/);
    assert.match(cartHtml(display, "Cine"), /Cine · Interna-X/);
  }));

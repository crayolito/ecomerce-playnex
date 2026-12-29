/** S3/S10 — the price region comes from the public IP; the geo cookie is only a fallback. */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { after, before, test } from "node:test";
import type { Pool } from "pg";
import { isHappyPathAvailable } from "../../scripts/pg-test-harness.mjs";
import { POST as quoteRoute } from "../../src/app/api/orders/quote/route.ts";
import { GET as repurchaseRoute } from "../../src/app/api/orders/[token]/repurchase/route.ts";
import { __resetCheckoutRateLimits } from "../../src/features/checkout/lib/rate-limit.ts";
import { getRequestPriceContext } from "../../src/features/product-detail/lib/request-price-context.ts";
import * as geo from "../../src/lib/currency/request-geo.ts";
import { __resetPoolForTests, getPool } from "../../src/lib/db/pool.ts";
import { generateOpaqueToken } from "../../src/lib/tokens/opaque-token.ts";
import { withSavepointPool } from "../helpers/pg-savepoint-pool.ts";
import { openPricingPool, prepareStore, seedPricedVariant, seedUser } from "../helpers/pricing-fixtures.ts";

const BO_IP = "200.87.0.1";
const US_IP = "8.8.8.8";
const CONTEXT_KEY = "__PLAYNEX_HEADERS_CONTEXT__";
const hasDb = isHappyPathAvailable();
let pool: Pool | null = null;

before(() => {
  process.env.TRUST_PROXY_HOPS = "1";
  process.env.PLAYNEX_DB_HARNESS = "1";
});
after(async () => {
  __resetPoolForTests();
  await pool?.end();
});

function headersFor(ip: string, cookies: Record<string, string>): Headers {
  const headers = new Headers({ "x-forwarded-for": ip, "cf-ipcountry": "BO", "x-price-region": "bolivia" });
  const cookie = Object.entries(cookies).map(([k, v]) => `${k}=${v}`).join("; ");
  if (cookie) headers.set("cookie", cookie);
  headers.set("content-type", "application/json");
  return headers;
}

async function inRequest<T>(ip: string, cookies: Record<string, string>, fn: (headers: Headers) => Promise<T>): Promise<T> {
  const headers = headersFor(ip, cookies);
  Reflect.set(globalThis, CONTEXT_KEY, {
    cookies: { get: (name: string) => (name in cookies ? { name, value: cookies[name] } : undefined) },
    headers,
  });
  try {
    return await fn(headers);
  } finally {
    Reflect.deleteProperty(globalThis, CONTEXT_KEY);
  }
}

const cases: Array<[string, Record<string, string>, string]> = [
  [BO_IP, {}, "bolivia"],
  [BO_IP, { playnex_geo_country: "OTHER" }, "bolivia"],
  [US_IP, { playnex_geo_country: "BO" }, "foreign"],
  ["127.0.0.1", { playnex_geo_country: "BO" }, "bolivia"],
  ["127.0.0.1", { playnex_geo_country: "OTHER" }, "foreign"],
  ["127.0.0.1", { playnex_geo_country: "junk" }, "foreign"],
  ["127.0.0.1", { playnex_currency: "BOB" }, "foreign"],
  ["127.0.0.1", {}, "foreign"],
];

test("S3/S10: IP wins over a forged cookie; no country means foreign", async () => {
  for (const [ip, cookies, expected] of cases) {
    await inRequest(ip, cookies, async (headers) => {
      assert.equal(await geo.readPriceRegion(), expected, `${ip} ${JSON.stringify(cookies)}`);
      assert.equal(geo.priceRegionFromRequest({ headers }), expected);
    });
  }
});

test("S3: readGeoCountry keeps its cookie-first behavior for currency", async () => {
  assert.equal(await inRequest(US_IP, { playnex_geo_country: "BO" }, () => geo.readGeoCountry()), "BO");
});

test("S3: browser geolocation is requested even with a chosen currency", async () => {
  assert.equal(await inRequest("127.0.0.1", { playnex_currency: "USD" }, () => geo.shouldPromptBrowserGeolocation()), true);
  assert.equal(await inRequest("127.0.0.1", { playnex_geo_country: "BO" }, () => geo.shouldPromptBrowserGeolocation()), false);
  assert.equal(await inRequest(US_IP, {}, () => geo.shouldPromptBrowserGeolocation()), false);
});

test("S3: every entry point wires the server region, and a new geo cookie refreshes prices", () => {
  const src = (p: string) => readFileSync(p, "utf8");
  assert.match(src("src/app/api/orders/route.ts"), /region: priceRegionFromRequest\(request\)/);
  assert.match(src("src/features/shop-home/data/home-view.ts"), /readPriceRegion\(\)/);
  assert.match(src("src/features/shop-home/components/geo-currency-sync.tsx"), /GEO_COUNTRY_CHANGED_EVENT[\s\S]*router\.refresh\(\)/);
  assert.match(src("src/features/checkout/lib/use-checkout-quote.ts"), /addEventListener\(GEO_COUNTRY_CHANGED_EVENT/);
  assert.match(src("src/features/cart-view/components/cart-view-client.tsx"), /useQuotedCart\(/);
  assert.match(src("src/features/cart-view/lib/use-quoted-cart.ts"), /useCheckoutQuote\(/);
});

test("S3/S10: quote and repurchase routes ignore tampered region and view currency", { skip: !hasDb }, async () => {
  pool = await openPricingPool();
  await withSavepointPool(pool, async (db, c) => {
    process.env.DATABASE_URL = process.env.DATABASE_URL ?? (await import("../../scripts/pg-test-harness.mjs")).resolveTestDatabaseUrl() ?? undefined;
    class Injected {
      constructor() {
        return db as unknown as Injected;
      }
    }
    __resetPoolForTests();
    getPool(process.env, Injected as unknown as typeof Pool);
    await prepareStore(c);
    const { variantId } = await seedPricedVariant(c);

    const ctx = await inRequest(BO_IP, { playnex_currency: "USD" }, () => getRequestPriceContext());
    assert.equal(ctx.region, "bolivia");
    assert.equal(ctx.currency, "USD");

    const quoted = (ip: string, cookies: Record<string, string>, currency = "USD") =>
      inRequest(ip, cookies, async (headers) => {
        __resetCheckoutRateLimits();
        const body = { lines: [{ variantId, quantity: 1, unitPrice: "0.01" }], currency, region: "bolivia", priceRegion: "bolivia", role: "reseller", total: "0.01" };
        const res = await quoteRoute(new Request("http://localhost/api/orders/quote?region=bolivia", { method: "POST", headers, body: JSON.stringify(body) }));
        assert.equal(res.status, 200, await res.clone().text());
        return (await res.json()).data.total;
      });
    assert.equal(await quoted(US_IP, { playnex_geo_country: "BO" }), "120.00");
    assert.equal(await quoted(BO_IP, {}), "110.00");
    assert.equal(await quoted(BO_IP, { playnex_currency: "BOB" }, "BOB"), "1100.00");

    const { plaintext, hash } = generateOpaqueToken();
    const order = (await c.query(
      `INSERT INTO orders (guest_email, buyer_type, access_token_hash, status, currency, subtotal, discount_total, total, expires_at, price_audience, fx_rate_to_bob)
       VALUES ('r@test.local','guest',$1,'expired','USD',1,0,1, now(), 'client', 10) RETURNING id`, [hash])).rows[0].id;
    await c.query(
      `INSERT INTO order_items (order_id, variant_id, product_title, variant_name, fulfillment_type, quantity, list_price, unit_price, line_total)
       VALUES ($1,$2,'p','v','manual_chat',1,1,1,1)`, [order, variantId]);
    const again = async (ip: string, cookies: Record<string, string> = {}) => {
      __resetCheckoutRateLimits();
      const req = new Request(`http://localhost/api/orders/${plaintext}/repurchase?region=bolivia`, { headers: headersFor(ip, { playnex_currency: "USD", ...cookies }) });
      const res = await repurchaseRoute(req, { params: Promise.resolve({ token: plaintext }) });
      assert.equal(res.status, 200);
      return (await res.json()).data.lines[0].display.unitPriceAmount;
    };
    assert.equal(await again(BO_IP), "110.00");
    assert.equal(await again(US_IP, { playnex_geo_country: "BO" }), "120.00");

    const reseller = await seedUser(c, "reseller");
    const session = generateOpaqueToken();
    await c.query(`INSERT INTO sessions (user_id, token_hash, expires_at, last_seen_at) VALUES ($1,$2, now() + interval '1 day', now())`, [reseller.userId, session.hash]);
    assert.equal(await again(BO_IP, { playnex_session: session.plaintext }), "102.00");
  });
});

test("S3: the cart shows the server-quoted unit prices", async () => {
  const { cartQuoteLines, withQuotedPrices } = await import("../../src/features/cart-view/lib/cart-quoted-prices.ts");
  const line = (variantId: string, quantity: number) => ({
    variantId, quantity, inputData: {},
    display: { productId: null, productTitle: "p", variantName: "v", imageUrl: "", unitPriceAmount: "1.00" },
  });
  const cart = { version: 1 as const, lines: [line("a", 2), line("a", 3), line("b", 1)], updatedAt: "" };
  assert.deepEqual(cartQuoteLines(cart).map((l) => [l.variantId, l.quantity]), [["a", 1], ["b", 1]]);
  const shown = withQuotedPrices(cart, [
    { variantId: "a", status: "priced", unitPrice: "110.00", lineTotal: "110.00" },
    { variantId: "b", status: "unavailable", code: "VARIANT_UNAVAILABLE" },
  ]);
  assert.deepEqual(shown.lines.map((l) => [l.display.unitPriceAmount, l.quantity]), [["110.00", 2], ["110.00", 3], ["1.00", 1]]);
  assert.equal(cart.lines[0].display.unitPriceAmount, "1.00");
});

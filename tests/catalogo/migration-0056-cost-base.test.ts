/** 0056 — admin fixed bases become cost-tied bases without changing any price (S7, S8). */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { after, test } from "node:test";
import type { Pool, PoolClient } from "pg";
import { isHappyPathAvailable, withTestTransaction } from "../../scripts/pg-test-harness.mjs";
import { resolveUnitPricesBatch } from "../../src/features/product-detail/lib/price-resolver.ts";
import { PRICE_BELOW_COST, PRICE_MARGIN_AT_RISK } from "../../src/lib/errors/codes.ts";
import type { SessionDTO } from "../../src/lib/session/types.ts";
import { openPricingPool, prepareStore, seedPricedVariant } from "../helpers/pricing-fixtures.ts";

const MIGRATION_0056 = "db/migrations/0056_variant_single_cost_base.sql";

let pool: Pool | null = null;
after(async () => {
  await pool?.end();
});
const gated = { skip: !isHappyPathAvailable() };

type Sql = { up: string; down: string };
type Seed = NonNullable<Parameters<typeof seedPricedVariant>[1]>;

function migration0056(): Sql {
  const [up = "", down = ""] = readFileSync(MIGRATION_0056, "utf8").split("-- migrate:down");
  return { up, down };
}

async function inStore(fn: (c: PoolClient, sql: Sql) => Promise<void>) {
  const sql = migration0056();
  pool ??= await openPricingPool();
  await withTestTransaction(pool, async (c: PoolClient) => {
    // Rows committed by other suites must not influence the converted counts.
    await c.query(`UPDATE product_variants SET price_base_usd = NULL WHERE price_base_usd IS NOT NULL`);
    await prepareStore(c, "6.960000");
    await fn(c, sql);
  });
}

async function seed(c: PoolClient, opts: Seed): Promise<string> {
  return (await seedPricedVariant(c, opts)).variantId;
}

async function seedProviderVariant(c: PoolClient): Promise<string> {
  const variant = await c.query<{ id: string }>(
    `INSERT INTO provider_variants (provider, external_price_id, cost, currency)
     VALUES ('centralone', $1, 5, 'USD') RETURNING id`,
    [`p56-${randomUUID()}`],
  );
  return variant.rows[0].id;
}

/** ctid moves on every UPDATE, so an equal snapshot proves the row was not even rewritten. */
async function snapshot(c: PoolClient, ids: string[]) {
  const { rows } = await c.query(
    `SELECT v.ctid::text AS ctid, to_jsonb(v) AS row FROM product_variants v WHERE id = ANY($1::uuid[]) ORDER BY id`,
    [ids],
  );
  assert.equal(rows.length, ids.length);
  return rows;
}

async function pricing(c: PoolClient, id: string) {
  const { rows } = await c.query(
    `SELECT price_base_mode AS mode, price_base_usd::text AS base, cost_amount::text AS cost, cost_currency AS currency
       FROM product_variants WHERE id = $1`,
    [id],
  );
  return rows[0];
}

const converted = (cost: string) => ({ mode: "derived", base: null, cost, currency: "USD" });
const restored = (base: string) => ({ mode: "manual", base, cost: null, currency: null });

/** The 4 prices in both currencies through the real resolver: amount, or error code when blocked. */
async function prices(c: PoolClient, id: string): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  for (const region of ["bolivia", "foreign"] as const) {
    for (const role of ["customer", "reseller"] as const) {
      for (const currency of ["USD", "BOB"] as const) {
        const session: SessionDTO = { userId: "u-56", role };
        const [result] = await resolveUnitPricesBatch({ variantIds: [id], session, currency, region, db: c });
        out[`${region}/${role}/${currency}`] = result.ok ? result.price.amount : result.code;
      }
    }
  }
  return out;
}

async function sellablePrices(c: PoolClient, id: string) {
  const out = await prices(c, id);
  assert.equal(Object.keys(out).length, 8);
  for (const [slot, amount] of Object.entries(out)) assert.match(amount, /^\d+\.\d{2}$/, slot);
  return out;
}

async function noticesOf(c: PoolClient, sql: string): Promise<string[]> {
  const seen: string[] = [];
  const listener = (notice: { message?: string }) => seen.push(notice.message ?? "");
  c.on("notice", listener);
  try {
    await c.query(sql);
  } finally {
    c.off("notice", listener);
  }
  return seen.filter((message) => message.startsWith("0056"));
}

test("0056: the migration exists and the canonical schema registers it", () => {
  assert.ok(existsSync(MIGRATION_0056), "missing 0056");
  assert.ok(readFileSync("db/schema.sql", "utf8").includes("('0056')"));
});

const PRICED_CASES: Array<{ name: string; opts: Seed; cost: string }> = [
  { name: "cost absent", opts: { base: "100.00" }, cost: "100.0000" },
  { name: "cost equal to base", opts: { base: "25.00", cost: "25.0000" }, cost: "25.0000" },
  { name: "lower USD cost", opts: { base: "10.00", cost: "3.5000" }, cost: "10.0000" },
  { name: "BOB cost", opts: { base: "10.00", cost: "5.0000", costCurrency: "BOB" }, cost: "10.0000" },
  {
    name: "awkward cents and 4-decimal markups",
    opts: { base: "13.37", cost: "13.3650", markups: ["49.5138", "0.0001", "33.3333", "999.9999"] },
    cost: "13.3700",
  },
  { name: "half-cent rounding", opts: { base: "0.01", markups: ["50", "49.9999", "0", "150"] }, cost: "0.0100" },
  { name: "zero base", opts: { base: "0.00" }, cost: "0.0000" },
];

for (const { name, opts, cost } of PRICED_CASES) {
  test(`0056: ${name} keeps the 4 prices in USD and BOB after up and after down`, gated, () =>
    inStore(async (c, { up, down }) => {
      const id = await seed(c, opts);
      const before = await sellablePrices(c, id);
      const [{ row: original }] = await snapshot(c, [id]);

      await c.query(up);
      assert.deepEqual(await pricing(c, id), converted(cost));
      assert.deepEqual(await sellablePrices(c, id), before);

      await c.query(down);
      assert.deepEqual(await pricing(c, id), restored(opts.base as string));
      assert.deepEqual(await sellablePrices(c, id), before);

      // Everything outside the base and the cost pair is byte-identical after the round trip.
      const [{ row: final }] = await snapshot(c, [id]);
      const ignored = { cost_amount: null, cost_currency: null, updated_at: null };
      assert.deepEqual({ ...final, ...ignored }, { ...original, ...ignored });
    }));
}

test("0056: up only rewrites the base and the cost pair", gated, () =>
  inStore(async (c, { up }) => {
    const id = await seed(c, { base: "19.99", cost: "4.0000", markups: ["1.2345", "2", "3", "4"], stock: 7 });
    const [{ row: before }] = await snapshot(c, [id]);
    await c.query(up);
    const [{ row: after }] = await snapshot(c, [id]);
    assert.deepEqual(
      { ...after, updated_at: null },
      { ...before, updated_at: null, price_base_mode: "derived", price_base_usd: null, cost_amount: 19.99, cost_currency: "USD" },
    );
  }));

test("0056: provider, unpriced and already derived variants are not rewritten by up", gated, () =>
  inStore(async (c, { up }) => {
    const providerFixed = await seed(c, { base: "50.00", cost: "5.0000", providerVariantId: await seedProviderVariant(c) });
    const providerDerived = await seed(c, { mode: "derived", cost: "5.0000", providerVariantId: await seedProviderVariant(c) });
    const unpriced = await seed(c, { base: null, cost: "5.0000" });
    const derivedBob = await seed(c, { mode: "derived", cost: "70.0000", costCurrency: "BOB" });
    const derivedUsd = await seed(c, { mode: "derived", cost: "1.2345" });
    const ids = [providerFixed, providerDerived, unpriced, derivedBob, derivedUsd];
    const before = await snapshot(c, ids);
    await c.query(up);
    assert.deepEqual(await snapshot(c, ids), before);
  }));

test("0056: down leaves provider, unpriced, BOB and sub-cent costs alone", gated, () =>
  inStore(async (c, { down }) => {
    const providerFixed = await seed(c, { base: "50.00", cost: "5.0000", providerVariantId: await seedProviderVariant(c) });
    const providerDerived = await seed(c, { mode: "derived", cost: "5.0000", providerVariantId: await seedProviderVariant(c) });
    const unpriced = await seed(c, { base: null, cost: "5.0000" });
    const derivedBob = await seed(c, { mode: "derived", cost: "70.0000", costCurrency: "BOB" });
    const subCent = await seed(c, { mode: "derived", cost: "1.2345" });
    const noCost = await seed(c, { mode: "derived" });
    const ids = [providerFixed, providerDerived, unpriced, derivedBob, subCent, noCost];
    const before = await snapshot(c, ids);
    await c.query(down);
    assert.deepEqual(await snapshot(c, ids), before);
  }));

test("0056: soft-deleted and disabled rows convert and stay deleted and disabled", gated, () =>
  inStore(async (c, { up, down }) => {
    const id = await seed(c, { base: "8.50", cost: "2.0000" });
    await c.query(`UPDATE product_variants SET deleted_at = now(), is_enabled = false WHERE id = $1`, [id]);
    const flags = async () =>
      (await c.query(`SELECT deleted_at IS NOT NULL AS gone, is_enabled FROM product_variants WHERE id = $1`, [id])).rows[0];
    await c.query(up);
    assert.deepEqual(await pricing(c, id), converted("8.5000"));
    assert.deepEqual(await flags(), { gone: true, is_enabled: false });
    await c.query(down);
    assert.deepEqual(await pricing(c, id), restored("8.50"));
    assert.deepEqual(await flags(), { gone: true, is_enabled: false });
  }));

test("0056: reports converted and overwritten-cost counts; a second run is a no-op", gated, () =>
  inStore(async (c, { up }) => {
    const ids = [
      await seed(c, { base: "10.00" }),
      await seed(c, { base: "10.00", cost: "10.0000" }),
      await seed(c, { base: "10.00", cost: "4.0000" }),
      // Same number, other currency: the previous cost was different.
      await seed(c, { base: "10.00", cost: "10.0000", costCurrency: "BOB" }),
    ];
    assert.deepEqual(await noticesOf(c, up), ["0056: 4 variante(s) convertidas, 2 con un costo previo distinto"]);
    const once = await snapshot(c, ids);
    assert.deepEqual(await noticesOf(c, up), ["0056: 0 variante(s) convertidas, 0 con un costo previo distinto"]);
    assert.deepEqual(await snapshot(c, ids), once);
  }));

/** Documented exception: prices blocked by the fixed-base cost guards become sellable at that same price. */
test("0056: a fixed price blocked by the minimum margin or by the cost floor becomes sellable", gated, () =>
  inStore(async (c, { up }) => {
    await c.query(`UPDATE store_settings SET min_margin_pct = 50`);
    const markups: Seed["markups"] = ["0", "0", "0", "0"];
    const thin = await seed(c, { base: "100.00", cost: "90.0000", markups });
    const belowCost = await seed(c, { base: "100.00", cost: "120.0000", markups });
    for (const [id, code] of [[thin, PRICE_MARGIN_AT_RISK], [belowCost, PRICE_BELOW_COST]]) {
      assert.deepEqual([...new Set(Object.values(await prices(c, id)))], [code]);
    }
    await c.query(up);
    for (const id of [thin, belowCost]) {
      const now = await sellablePrices(c, id);
      assert.deepEqual([...new Set(Object.values(now))].sort(), ["100.00", "696.00"]);
    }
  }));

test("0056: down keeps every variant sellable under a minimum margin; up can run again", gated, () =>
  inStore(async (c, { up, down }) => {
    await c.query(`UPDATE store_settings SET min_margin_pct = 50`);
    const id = await seed(c, { base: "20.00", markups: ["0", "1", "2", "3"] });
    const before = await sellablePrices(c, id);
    await c.query(up);
    await c.query(down);
    assert.deepEqual(await sellablePrices(c, id), before);
    const once = await snapshot(c, [id]);
    await c.query(down);
    assert.deepEqual(await snapshot(c, [id]), once);
    await c.query(up);
    assert.deepEqual(await pricing(c, id), converted("20.0000"));
    assert.deepEqual(await sellablePrices(c, id), before);
  }));

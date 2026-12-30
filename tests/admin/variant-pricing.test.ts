/** S2/S4/S10 — admin and provider pricing contract, validation, authz and preview parity. */
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { after, test } from "node:test";
import type { Pool, PoolClient } from "pg";
import { isHappyPathAvailable } from "../../scripts/pg-test-harness.mjs";
import type { ActionResult } from "../../src/features/admin/data/admin-mutation.ts";
import { catalogCommands } from "../../src/features/admin/data/catalog-admin-commands.ts";
import { settingsUpdateSchema, variantCreateSchema, variantUpdateSchema } from "../../src/features/admin/data/catalog-schemas.ts";
import { buildInitialVariantPayload, buildVariantPayload, emptyVariantDraft, variantDraftFromRow } from "../../src/features/admin/lib/admin-product-draft.ts";
import { resolveUnitPricesBatch } from "../../src/features/product-detail/lib/price-resolver.ts";
import { linkProviderVariant, linkProviderVariantSchema } from "../../src/features/vemper/application/link-provider-variant.ts";
import { insertImportedVariant, loadImportMarginPct } from "../../src/features/vemper/data/provider-import.ts";
import * as draftLib from "../../src/features/admin/lib/admin-product-draft.ts";
import { fixedPricing, openPricingPool, PRICING_CONTRACT, seedPricedVariant, withAdminHarness, ZERO_MARKUPS, type AdminHarness } from "../helpers/pricing-fixtures.ts";

const dbTest = isHappyPathAvailable() ? test : test.skip;
let shared: Pool | null = null;
after(async () => {
  await shared?.end();
});
process.env.PLAYNEX_DATA_KEYRING = Buffer.concat([Buffer.from([1]), Buffer.from([1]), randomBytes(32)]).toString("base64");
const ID = "11111111-1111-4111-8111-111111111111";
const withAdmin = async (fn: (h: AdminHarness & { cmd: ReturnType<typeof catalogCommands> }) => Promise<void>) =>
  withAdminHarness((shared ??= await openPricingPool()), (h) => fn({ ...h, cmd: catalogCommands(h.deps) }));

function ok<T>(r: ActionResult<T>): T {
  if (!r.ok) assert.fail(JSON.stringify(r));
  return r.data;
}
function fails(r: ActionResult<unknown>, code: string) {
  assert.ok(!r.ok, JSON.stringify(r));
  assert.equal(r.error.code, code);
  assert.ok(r.error.correlationId);
}
const accepts = (pricing: unknown) => variantCreateSchema.safeParse({ productId: ID, name: "v", pricing }).success;

async function plan(c: PoolClient, cost: string): Promise<string> {
  return (await c.query(`INSERT INTO provider_variants (provider, external_price_id, cost, is_active) VALUES ('zonamovie',$1,$2,true) RETURNING id`, [randomUUID(), cost])).rows[0].id;
}
const COLS = `price_base_mode AS mode, price_base_usd::text AS base, markup_bolivia_client_pct::text AS a, markup_bolivia_reseller_pct::text AS b, markup_foreign_client_pct::text AS c, markup_foreign_reseller_pct::text AS d`;
const stored = async (c: PoolClient, id: string) => (await c.query(`SELECT ${COLS} FROM product_variants WHERE id = $1`, [id])).rows[0];

test("S2 validation: required base, 0..1000 with 4 decimals, strict allowlist", () => {
  assert.equal(variantCreateSchema.safeParse({ productId: ID, name: "v" }).success, false);
  for (const baseUsd of ["", "0", "0.00", "-1", "1.234", 10, null, "1e3"]) assert.equal(accepts({ baseUsd }), false, String(baseUsd));
  assert.equal(accepts({ markups: {} }), false);
  assert.equal(accepts({ baseUsd: "0.01" }), true);
  for (const pct of ["0", "1000", "1000.0000", "12.3456", "", null, undefined]) {
    assert.equal(accepts({ baseUsd: "1", markups: { boliviaClient: pct } }), true, String(pct));
  }
  for (const pct of ["-1", "1000.0001", "1001", "1.23456", "abc", 5]) {
    assert.equal(accepts({ baseUsd: "1", markups: { foreignReseller: pct } }), false, String(pct));
  }
  assert.equal(accepts({ baseUsd: "1", markups: { other: "1" } }), false);
  assert.equal(accepts({ baseUsd: "1", finalUsd: "1" }), false);
  assert.equal(accepts({ baseMode: "derived", markups: {} }), false);
  assert.equal(accepts({ baseMode: "manual", baseUsd: "1" }), false);
  const costPair = { costAmount: "1", costCurrency: "USD" };
  assert.equal(variantCreateSchema.safeParse({ productId: ID, name: "v", pricing: { baseUsd: "1" }, ...costPair }).success, false);
  assert.equal(variantUpdateSchema.safeParse({ id: ID, ...costPair }).success, false);
  assert.equal(variantUpdateSchema.safeParse({ id: ID, slots: { clientUsd: { mode: "manual", amount: "1" } } }).success, false);
  assert.equal(variantUpdateSchema.safeParse({ id: ID, pricing: { markups: {} } }).success, false);
  assert.equal(linkProviderVariantSchema.safeParse({ productVariantId: ID, providerVariantId: ID, markups: { boliviaClient: "1000.5" } }).success, false);
  assert.equal(linkProviderVariantSchema.safeParse({ productVariantId: ID, providerVariantId: ID, margins: { clientUsd: 5 } }).success, false);
});

test("S4: the global reseller discount leaves admin configuration", () => {
  assert.equal(settingsUpdateSchema.safeParse({ resellerDiscountPct: "5" }).success, false);
  assert.equal(settingsUpdateSchema.safeParse({ minMarginPct: "5" }).success, true);
  assert.doesNotMatch(readFileSync("src/features/admin/components/admin-config-view.tsx", "utf8"), /resellerDiscountPct/);
});

test("S10 consumer: the form builds the contract request and reads the contract response", () => {
  const draft = {
    ...emptyVariantDraft(),
    name: "v",
    pricing: { ...emptyVariantDraft().pricing, baseUsd: PRICING_CONTRACT.request.baseUsd, markups: { ...PRICING_CONTRACT.request.markups } },
  };
  const built = buildVariantPayload(draft);
  assert.ok(built.ok);
  assert.deepEqual(built.payload.pricing, PRICING_CONTRACT.request);
  assert.ok(variantCreateSchema.safeParse({ productId: ID, ...built.payload }).success);
  const initial = buildInitialVariantPayload(draft, "own_stock", "PRICE-1");
  assert.ok(initial.ok);
  assert.deepEqual(initial.payload.pricing, PRICING_CONTRACT.request);
  assert.equal(buildVariantPayload({ ...emptyVariantDraft(), name: "v" }).ok, false);
  assert.equal(buildVariantPayload({ ...draft, pricing: { ...draft.pricing, markups: { ...draft.pricing.markups, boliviaClient: "1001" } } }).ok, false);

  const loaded = variantDraftFromRow({
    id: ID, productId: ID, name: "v", fulfillmentType: "manual_chat", isEnabled: true, position: 0, isProvider: false,
    provider: null, costAmount: null, costCurrency: null, stockQuantity: null, availableUnits: null, providerStock: null,
    pricing: { ...PRICING_CONTRACT.response, markups: { ...PRICING_CONTRACT.response.markups } }, inputSchema: [], updatedAt: "",
  });
  assert.equal(loaded.pricing.baseUsd, "100.00");
  for (const { key } of draftLib.PRICING_FIELDS) {
    const preview = draftLib.previewFinalPrice({ base: loaded.pricing.baseUsd, markupPct: loaded.pricing.markups[key], usdToBobRate: "2" });
    assert.ok(preview?.ok);
    assert.equal(preview.usd, PRICING_CONTRACT.finalUsd[key]);
    assert.ok(preview.bob);
  }
});

test("S10 consumer: preview of empty and invalid inputs", () => {
  assert.deepEqual(draftLib.previewFinalPrice({ base: "100", markupPct: "", usdToBobRate: "6.96" }), { ok: true, usd: "100.00", bob: "696.00" });
  assert.equal(draftLib.previewFinalPrice({ base: "", markupPct: "2" }), null);
  assert.equal(draftLib.previewFinalPrice({ base: "100", markupPct: "-2" })?.ok, false);
});

dbTest("S10 provider: the server stores the contract request and answers the contract response", () =>
  withAdmin(async ({ c, cmd }) => {
    const { productId } = await seedPricedVariant(c);
    const id = String(ok(await cmd.createVariant({ productId, name: "n", fulfillmentType: "manual_chat", pricing: PRICING_CONTRACT.request })).id);
    const row = ok(await cmd.listVariants({ productId })).find((v) => v.id === id);
    assert.deepEqual(row?.pricing, PRICING_CONTRACT.response);
    const audit = (await c.query(`SELECT after FROM audit_log WHERE entity_id = $1`, [id])).rows[0];
    assert.equal(audit.after.cost_amount, "100.0000");

    ok(await cmd.updateVariant({ id, name: "renamed" }));
    assert.equal((await stored(c, id)).a, "10.0000");
    ok(await cmd.updateVariant({ id, pricing: fixedPricing("50") }));
    assert.deepEqual(await stored(c, id), { mode: "derived", base: null, a: "0.0000", b: "0.0000", c: "0.0000", d: "0.0000" });
    const cost = (await c.query(`SELECT cost_amount::text AS amount, cost_currency AS currency FROM product_variants WHERE id = $1`, [id])).rows[0];
    assert.deepEqual(cost, { amount: "50.0000", currency: "USD" }, "the cost base is the stored cost");
    fails(await cmd.updateVariant({ id, pricing: { baseMode: "derived" } }), "VARIANT_POLICY_VIOLATION");

    const slug = `c-${randomUUID().slice(0, 8)}`;
    const created = ok(await cmd.createProduct({ title: "C", slug, manualFulfillmentType: "code_pool", initialVariant: { fulfillmentType: "own_stock", pricing: fixedPricing("3"), stockText: "PRICE-1" } }));
    assert.deepEqual(ok(await cmd.listVariants({ productId: String(created.id) }))[0].pricing, { baseMode: "derived", baseUsd: "3.00", markups: ZERO_MARKUPS });
  }));

dbTest("S10: pricing writes need an admin and roll back when the audit fails", () =>
  withAdmin(async ({ c, cmd, deps }) => {
    const { productId, variantId } = await seedPricedVariant(c);
    const before = await stored(c, variantId);
    const anon = catalogCommands({ ...deps, getSession: async () => null });
    const customer = catalogCommands({ ...deps, getSession: async () => ({ userId: randomUUID(), role: "customer" }) });
    for (const [commands, code] of [[anon, "UNAUTHENTICATED"], [customer, "FORBIDDEN"]] as const) {
      fails(await commands.createVariant({ productId, name: "x", pricing: fixedPricing("1") }), code);
      fails(await commands.updateVariant({ id: variantId, pricing: fixedPricing("1") }), code);
      fails(await commands.listVariants({ productId }), code);
    }
    await c.query(`CREATE FUNCTION pg_temp.boom() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'boom'; END $$`);
    await c.query(`CREATE TRIGGER boom BEFORE INSERT ON audit_log FOR EACH ROW EXECUTE FUNCTION pg_temp.boom()`);
    try {
      assert.equal((await cmd.updateVariant({ id: variantId, pricing: fixedPricing("1") })).ok, false);
    } catch (e) {
      assert.match(String(e), /boom/);
    }
    assert.deepEqual(await stored(c, variantId), before);
  }));

dbTest("S2 provider: import, link, cost-tied edit and unlink", () =>
  withAdmin(async ({ c, cmd, deps }) => {
    await c.query(`UPDATE store_settings SET default_commission_pct = 15`);
    const { productId, variantId } = await seedPricedVariant(c);
    const imported = await insertImportedVariant(c, { productId, name: "imp", providerVariantId: await plan(c, "10"), cost: "10", inputSchema: [], marginPct: await loadImportMarginPct(c) });
    assert.deepEqual(await stored(c, imported), { mode: "derived", base: null, a: "15.0000", b: "15.0000", c: "15.0000", d: "15.0000" });

    ok(await linkProviderVariant(deps, { productVariantId: variantId, providerVariantId: await plan(c, "20"), fulfillmentType: "provider_code", isEnabled: true, markups: { boliviaClient: "10", foreignClient: "5.5" } }));
    assert.deepEqual(await stored(c, variantId), { mode: "derived", base: null, a: "10.0000", b: "0.0000", c: "5.5000", d: "0.0000" });

    const row = ok(await cmd.listVariants({ productId })).find((v) => v.id === variantId);
    assert.ok(row);
    const built = buildVariantPayload(variantDraftFromRow(row));
    assert.ok(built.ok);
    assert.equal("baseUsd" in (built.payload.pricing ?? {}), false);
    ok(await cmd.updateVariant({ id: variantId, pricing: { ...built.payload.pricing, markups: { boliviaClient: "50" } } }));
    fails(await cmd.updateVariant({ id: variantId, pricing: fixedPricing("5") }), "VARIANT_POLICY_VIOLATION");
    await c.query(`UPDATE product_variants SET cost_amount = 30 WHERE id = $1`, [variantId]);
    const [price] = await resolveUnitPricesBatch({ variantIds: [variantId], session: null, currency: "USD", region: "bolivia", db: c });
    assert.ok(price.ok);
    assert.equal(price.price.amount, "45.00");

    ok(await linkProviderVariant(deps, { productVariantId: variantId, providerVariantId: null }));
    assert.deepEqual(await stored(c, variantId), { mode: "manual", base: null, a: "0.0000", b: "0.0000", c: "0.0000", d: "0.0000" });
    assert.equal(ok(await cmd.listVariants({ productId })).find((v) => v.id === variantId)?.pricing, null);

    await c.query(`UPDATE store_settings SET default_commission_pct = 1500`);
    await assert.rejects(() => loadImportMarginPct(c), /VALIDATION_FAILED|1000/);
  }));

dbTest("S10 property: final >= base and preview equals SQL", () =>
  withAdmin(async ({ c }) => {
    let seed = 20261228;
    const next = (max: number) => (seed = (seed * 1103515245 + 12345) % 2147483648) % max;
    const fmt = (n: number, d: number) => (n / 10 ** d).toFixed(d);
    for (let i = 0; i < 150; i++) {
      const derived = i % 3 === 0;
      const base = i === 0 ? "0.25" : derived ? fmt(1 + next(5_000_000), 4) : fmt(1 + next(i % 2 ? 2000 : 50_000_000), 2);
      const pct = i === 0 ? "2" : i === 1 ? "1000" : fmt(next(10_000_001), 4);
      const { variantId } = await seedPricedVariant(c, { base, mode: derived ? "derived" : "manual", cost: derived ? base : null, markups: [pct, "0", "0", "0"] });
      const expected = (await c.query(`SELECT round($1::numeric * (1 + $2::numeric / 100), 2)::text AS f, ($1::numeric) <= round($1::numeric * (1 + $2::numeric / 100), 2) AS ge`, [base, pct])).rows[0];
      const preview = draftLib.previewFinalPrice({ base, markupPct: pct, usdToBobRate: null });
      assert.ok(preview?.ok);
      assert.equal(preview.usd, expected.f, `${base} + ${pct}%`);
      const [price] = await resolveUnitPricesBatch({ variantIds: [variantId], session: null, currency: "USD", region: "bolivia", db: c });
      if (!expected.ge) {
        // Sub-cent provider costs can round below cost; the floor blocks the sale as before.
        assert.ok(!price.ok && price.code === "PRICE_BELOW_COST");
        continue;
      }
      assert.ok(price.ok);
      assert.equal(price.price.amount, preview.usd);
    }
  }));

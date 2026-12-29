/** 0054 — backfill of the base + four markups preserving current prices (S5, S10). */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { after, test } from "node:test";
import type { Pool, PoolClient } from "pg";
import { isHappyPathAvailable, withTestTransaction } from "../../scripts/pg-test-harness.mjs";
import { convertCostToCurrency } from "../../src/features/product-detail/lib/price-fx.ts";
import { MIGRATION_0054, migration0054, openPricingPool } from "../helpers/pricing-fixtures.ts";

let pool: Pool | null = null;
after(async () => {
  await pool?.end();
});
const gated = { skip: !isHappyPathAvailable() };

type Slot = { fixed: string } | { derived: string } | null;

async function inLegacy(fn: (c: PoolClient, sql: { up: string; down: string }, productId: string) => Promise<void>) {
  pool ??= await openPricingPool();
  await withTestTransaction(pool, async (c: PoolClient) => {
    const sql = migration0054();
    await c.query(sql.down);
    // Rows committed by other suites must not influence these cases.
    await c.query(`UPDATE product_variants SET deleted_at = now() WHERE deleted_at IS NULL`);
    await c.query(`UPDATE store_settings SET default_commission_pct = 10`);
    const product = await c.query<{ id: string }>(
      `INSERT INTO products (title, slug, status) VALUES ('m', $1, 'active') RETURNING id`,
      [`m54-${randomUUID().slice(0, 8)}`],
    );
    await fn(c, sql, product.rows[0].id);
  });
}

function slotCols(slot: Slot): [string, string | null, string | null] {
  if (slot && "derived" in slot) return ["derived", null, slot.derived];
  return ["manual", slot ? slot.fixed : null, null];
}

async function legacy(
  c: PoolClient,
  productId: string,
  client: Slot,
  reseller: Slot,
  cost?: [string, "USD" | "BOB"],
  deleted = false,
): Promise<string> {
  const r = await c.query<{ id: string }>(
    `INSERT INTO product_variants (product_id, name, fulfillment_type, price_mode, list_price,
       price_client_usd_mode, price_client_usd_amount, price_client_usd_margin_pct,
       price_reseller_usd_mode, price_reseller_usd_amount, price_reseller_usd_margin_pct,
       cost_amount, cost_currency, deleted_at)
     VALUES ($1, $2, 'manual_chat', 'fixed', 7, $3,$4,$5,$6,$7,$8,$9,$10, CASE WHEN $11 THEN now() END) RETURNING id`,
    [productId, randomUUID(), ...slotCols(client), ...slotCols(reseller), cost?.[0] ?? null, cost?.[1] ?? null, deleted],
  );
  return r.rows[0].id;
}

async function read(c: PoolClient, id: string) {
  const { rows } = await c.query(
    `SELECT price_base_mode AS mode, price_base_usd::text AS base,
            markup_bolivia_client_pct::text AS bc, markup_foreign_client_pct::text AS fc,
            markup_bolivia_reseller_pct::text AS br, markup_foreign_reseller_pct::text AS fr
       FROM product_variants WHERE id = $1`,
    [id],
  );
  const row = rows[0];
  assert.equal(row.bc, row.fc);
  assert.equal(row.br, row.fr);
  return { mode: row.mode, base: row.base, client: row.bc, reseller: row.br };
}

async function rejects(c: PoolClient, sql: string, re: RegExp) {
  await c.query("SAVEPOINT sp");
  await assert.rejects(() => c.query(sql), re);
  await c.query("ROLLBACK TO SAVEPOINT sp");
  const col = await c.query(
    `SELECT 1 FROM information_schema.columns WHERE column_name IN ('price_base_usd','price_region')`,
  );
  assert.equal(col.rowCount, 0);
}

test("0054: canonical schema has the new columns and keeps the legacy ones", () => {
  assert.ok(existsSync(MIGRATION_0054), "missing 0054");
  const schema = readFileSync("db/schema.sql", "utf8");
  for (const token of ["price_base_mode", "price_base_usd numeric(14,2)", "markup_bolivia_client_pct", "markup_foreign_reseller_pct", "price_region", "price_client_usd_amount", "('0054')"]) {
    assert.ok(schema.includes(token), token);
  }
});

test("0054: derived slots stay tied to cost with their margins; rerun is idempotent", gated, () =>
  inLegacy(async (c, { up }, p) => {
    const both = await legacy(c, p, { derived: "25" }, { derived: "8.5" }, ["10", "USD"]);
    const only = await legacy(c, p, null, { derived: "12" }, ["10", "BOB"]);
    await c.query(up);
    assert.deepEqual(await read(c, both), { mode: "derived", base: null, client: "25.0000", reseller: "8.5000" });
    assert.deepEqual(await read(c, only), { mode: "derived", base: null, client: "12.0000", reseller: "12.0000" });
    await c.query(`UPDATE product_variants SET markup_bolivia_client_pct = 3, markup_foreign_client_pct = 3 WHERE id = $1`, [both]);
    await c.query(up);
    assert.equal((await read(c, both)).client, "3.0000");
  }));

test("0054: fixed slots use the lower price as base and reproduce the higher one", gated, () =>
  inLegacy(async (c, { up }, p) => {
    const a = await legacy(c, p, { fixed: "110" }, { fixed: "100" });
    const b = await legacy(c, p, { fixed: "8" }, { fixed: "10" }, ["5", "USD"]);
    const odd = await legacy(c, p, { fixed: "19.99" }, { fixed: "13.37" });
    const zero = await legacy(c, p, { fixed: "0" }, { fixed: "0" });
    await c.query(up);
    assert.deepEqual(await read(c, a), { mode: "manual", base: "100.00", client: "10.0000", reseller: "0.0000" });
    assert.deepEqual(await read(c, b), { mode: "manual", base: "8.00", client: "0.0000", reseller: "25.0000" });
    assert.deepEqual(await read(c, zero), { mode: "manual", base: "0.00", client: "0.0000", reseller: "0.0000" });
    const { rows } = await c.query(
      `SELECT round(price_base_usd * (1 + markup_bolivia_client_pct / 100), 2)::text AS final,
              price_client_usd_amount::text AS legacy, list_price::text AS list_price
         FROM product_variants WHERE id = $1`,
      [odd],
    );
    assert.deepEqual(rows[0], { final: "19.99", legacy: "19.99", list_price: "7.00" });
  }));

test("0054: mixed slots are priced exactly like the old resolver, BOB cost included", gated, () =>
  inLegacy(async (c, { up }, p) => {
    await c.query(`INSERT INTO exchange_rates (base_currency, quote_currency, rate) VALUES ('USD','BOB',6.96)`);
    const usd = await legacy(c, p, { fixed: "15" }, { derived: "20" }, ["10", "USD"]);
    const bob = await legacy(c, p, { derived: "33.3" }, { fixed: "10" }, ["97.13", "BOB"]);
    const costUsd = convertCostToCurrency("97.1300", "BOB", "USD", "6.960000");
    const expected = (await c.query(`SELECT round($1::numeric * (1 + 33.3::numeric / 100), 2)::text AS v`, [costUsd])).rows[0].v;
    await c.query(up);
    assert.deepEqual(await read(c, usd), { mode: "manual", base: "12.00", client: "25.0000", reseller: "0.0000" });
    const { rows } = await c.query(
      `SELECT round(price_base_usd * (1 + markup_foreign_client_pct / 100), 2)::text AS v FROM product_variants WHERE id = $1`,
      [bob],
    );
    assert.equal(rows[0].v, expected);
  }));

test("0054: a missing slot copies the other; both missing stay incomplete", gated, () =>
  inLegacy(async (c, { up }, p) => {
    const one = await legacy(c, p, null, { fixed: "9" });
    const noCost = await legacy(c, p, { derived: "10" }, { fixed: "4" });
    const none = await legacy(c, p, null, { derived: "10" });
    await c.query(up);
    assert.deepEqual(await read(c, one), { mode: "manual", base: "9.00", client: "0.0000", reseller: "0.0000" });
    assert.deepEqual(await read(c, noCost), { mode: "manual", base: "4.00", client: "0.0000", reseller: "0.0000" });
    assert.deepEqual(await read(c, none), { mode: "manual", base: null, client: "0.0000", reseller: "0.0000" });
  }));

test("0054: a needed but absent FX rate aborts without changes", gated, () =>
  inLegacy(async (c, { up }, p) => {
    await c.query(`ALTER TABLE exchange_rates DISABLE TRIGGER trg_exchange_rates_append_only`);
    await c.query(`DELETE FROM exchange_rates`);
    await legacy(c, p, { derived: "10" }, { derived: "5" }, ["70", "BOB"]);
    await c.query("SAVEPOINT ok");
    await c.query(up);
    await c.query("ROLLBACK TO SAVEPOINT ok");
    await legacy(c, p, { derived: "10" }, { fixed: "20" }, ["70", "BOB"]);
    await rejects(c, up, /0054.*tasa|0054.*rate/i);
  }));

test("0054: unrepresentable live variants abort naming the count; deleted ones do not", gated, () =>
  inLegacy(async (c, { up }, p) => {
    const gone = await legacy(c, p, { fixed: "0" }, { fixed: "5" }, undefined, true);
    await c.query("SAVEPOINT bad");
    await legacy(c, p, { fixed: "0" }, { fixed: "5" });
    await legacy(c, p, { fixed: "12" }, { fixed: "1" });
    await legacy(c, p, { derived: "1000.0001" }, { derived: "5" }, ["1", "USD"]);
    await rejects(c, up, /0054.*\b3\b/);
    await c.query("ROLLBACK TO SAVEPOINT bad");
    const edge = await legacy(c, p, { fixed: "11" }, { fixed: "1" });
    await c.query(up);
    assert.equal((await read(c, edge)).client, "1000.0000");
    assert.equal((await read(c, gone)).base, null);
  }));

test("0054: default commission above 1000% aborts", gated, () =>
  inLegacy(async (c, { up }) => {
    await c.query(`UPDATE store_settings SET default_commission_pct = 1001`);
    await rejects(c, up, /0054.*default_commission_pct/);
  }));

test("0054: constraints and down", gated, () =>
  inLegacy(async (c, { up, down }, p) => {
    const id = await legacy(c, p, { fixed: "10" }, { fixed: "10" });
    await c.query(up);
    for (const set of ["markup_bolivia_client_pct = -1", "markup_foreign_reseller_pct = 1000.0001", "price_base_usd = -1", "price_base_mode = 'derived'"]) {
      await c.query("SAVEPOINT ck");
      await assert.rejects(() => c.query(`UPDATE product_variants SET ${set} WHERE id = $1`, [id]), /violates check/);
      await c.query("ROLLBACK TO SAVEPOINT ck");
    }
    await c.query(down);
    await c.query(down);
    const { rows } = await c.query(`SELECT price_client_usd_amount::text AS a FROM product_variants WHERE id = $1`, [id]);
    assert.equal(rows[0].a, "10.00");
  }));

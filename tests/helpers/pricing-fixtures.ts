/** Shared fixtures and the admin pricing contract artifact for the four-price suites. */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import type { Pool, PoolClient } from "pg";
import { ensureSchemaOnce, openHarnessPool, resolveTestDatabaseUrl } from "../../scripts/pg-test-harness.mjs";
import type { AdminDeps } from "../../src/features/admin/data/admin-mutation.ts";
import type { SessionDTO } from "../../src/lib/session/types.ts";
import { withSavepointPool } from "./pg-savepoint-pool.ts";

export const MIGRATION_0054 = "db/migrations/0054_variant_region_pricing.sql";

export function migration0054(): { up: string; down: string } {
  const [up = "", down = ""] = readFileSync(MIGRATION_0054, "utf8").split("-- migrate:down");
  return { up, down };
}

export const ZERO_MARKUPS = {
  boliviaClient: "0.0000",
  boliviaReseller: "0.0000",
  foreignClient: "0.0000",
  foreignReseller: "0.0000",
};

/** Fixed admin base with no markups. */
export function fixedPricing(baseUsd: string) {
  return { baseUsd, markups: {} };
}

/** Single artifact both sides of the admin contract are checked against. */
export const PRICING_CONTRACT = {
  request: {
    baseUsd: "100",
    markups: { boliviaClient: "10", boliviaReseller: "2", foreignClient: "20.5", foreignReseller: "" },
  },
  response: {
    baseMode: "derived",
    baseUsd: "100.00",
    markups: {
      boliviaClient: "10.0000",
      boliviaReseller: "2.0000",
      foreignClient: "20.5000",
      foreignReseller: "0.0000",
    },
  },
  finalUsd: { boliviaClient: "110.00", boliviaReseller: "102.00", foreignClient: "120.50", foreignReseller: "100.00" },
} as const;

export async function openPricingPool(): Promise<Pool> {
  const url = resolveTestDatabaseUrl();
  assert.ok(url);
  ensureSchemaOnce(url);
  return openHarnessPool(url);
}

type Db = Pick<PoolClient, "query">;

export async function seedUser(c: Db, role: SessionDTO["role"] = "customer"): Promise<SessionDTO> {
  const id = randomUUID();
  if (role === "reseller") {
    const authorizer = await seedUser(c, "admin");
    await c.query(
      `INSERT INTO users (id, email, password_hash, role, reseller_authorized_by, reseller_authorized_at)
       VALUES ($1, $2, 'x', 'reseller', $3, now())`,
      [id, `${id}@test.local`, authorizer.userId],
    );
  } else {
    await c.query(`INSERT INTO users (id, email, password_hash, role) VALUES ($1, $2, 'x', $3)`, [
      id,
      `${id}@test.local`,
      role,
    ]);
  }
  return { userId: id, role };
}

export async function prepareStore(c: Db, rate = "10.000000"): Promise<void> {
  await c.query(`INSERT INTO exchange_rates (base_currency, quote_currency, rate, note) VALUES ('USD','BOB',$1,'pricing')`, [rate]);
  await c.query(`UPDATE payment_methods SET is_enabled = true WHERE code IN ('binance_pay','qr_bob')`);
  await c.query(`UPDATE store_settings SET min_margin_pct = 0, reseller_discount_pct = 0`);
}

export async function seedPricedVariant(
  c: Db,
  opts: {
    base?: string | null;
    mode?: "manual" | "derived";
    cost?: string | null;
    costCurrency?: "USD" | "BOB";
    markups?: [string, string, string, string];
    providerVariantId?: string;
    stock?: number | null;
  } = {},
): Promise<{ productId: string; variantId: string }> {
  const slug = `pr-${randomUUID().slice(0, 8)}`;
  const product = await c.query<{ id: string }>(
    `INSERT INTO products (title, slug, status, description) VALUES ($1, $2, 'active', 't') RETURNING id`,
    [`P-${slug}`, slug],
  );
  const productId = product.rows[0].id;
  const mode = opts.mode ?? "manual";
  const cost = opts.cost ?? null;
  const variant = await c.query<{ id: string }>(
    `INSERT INTO product_variants (product_id, name, fulfillment_type, provider_variant_id, price_mode, list_price,
       is_enabled, cost_amount, cost_currency, stock_quantity, price_base_mode, price_base_usd,
       markup_bolivia_client_pct, markup_bolivia_reseller_pct, markup_foreign_client_pct, markup_foreign_reseller_pct)
     VALUES ($1, 'v1', $2, $3, 'fixed', 0, true, $4, $5, $6, $7, $8, $9, $10, $11, $12) RETURNING id`,
    [
      productId,
      opts.providerVariantId ? "provider_code" : "manual_chat",
      opts.providerVariantId ?? null,
      cost,
      cost === null ? null : (opts.costCurrency ?? "USD"),
      opts.stock ?? null,
      mode,
      mode === "derived" ? null : opts.base === undefined ? "100.00" : opts.base,
      ...(opts.markups ?? ["10", "2", "20", "5"]),
    ],
  );
  return { productId, variantId: variant.rows[0].id };
}

export type AdminHarness = {
  db: Pick<Pool, "connect" | "query">;
  c: PoolClient;
  admin: SessionDTO;
  deps: AdminDeps;
};

export function withAdminHarness(pool: Pool, fn: (h: AdminHarness) => Promise<void>): Promise<void> {
  return withSavepointPool(pool, async (db, c) => {
    const admin = await seedUser(c, "admin");
    await prepareStore(c);
    const deps: AdminDeps = {
      getSession: async () => admin,
      getIp: async () => "203.0.113.9",
      pool: db,
      invalidate: () => {},
      securitySink: () => {},
    };
    await fn({ db, c, admin, deps });
  });
}

/**
 * Value list for fixtures that used to set one fixed client and reseller price:
 * `<FIXED_PRICE_PAIR_COLUMNS>` in the column list and `fixedPricePairSql(client, reseller)` in VALUES.
 * Same mapping as migration 0054; a missing side copies the other.
 */
export const FIXED_PRICE_PAIR_COLUMNS =
  "price_base_usd, markup_bolivia_client_pct, markup_foreign_client_pct, markup_bolivia_reseller_pct, markup_foreign_reseller_pct";

export function fixedPricePairSql(client: string, reseller: string): string {
  const c = `coalesce((${client})::numeric, (${reseller})::numeric)`;
  const r = `coalesce((${reseller})::numeric, (${client})::numeric)`;
  const base = `least(${c}, ${r})`;
  const pct = (price: string) => `coalesce(round((${price} - ${base}) * 100 / nullif(${base}, 0), 4), 0)`;
  return `${base}, ${pct(c)}, ${pct(c)}, ${pct(r)}, ${pct(r)}`;
}

/** Same markup per role in both regions. */
export function roleMarkups(client: string, reseller: string) {
  return { boliviaClient: client, boliviaReseller: reseller, foreignClient: client, foreignReseller: reseller };
}

/**
 * Writes onto `price_base_*`/`markup_*` the prices older resolver fixtures describe per audience
 * (`price_<role>_usd_{mode,amount,margin_pct}` keys). BOB keys were never priced and are ignored.
 */
export async function applyLegacyRolePrices(
  c: Db,
  variantId: string,
  seed: Record<string, string | null | undefined> = {},
): Promise<void> {
  const read = (role: string) => {
    const derived = seed[`price_${role}_usd_mode`] === "derived";
    const value = seed[`price_${role}_usd_${derived ? "margin_pct" : "amount"}`] ?? null;
    return { derived, value };
  };
  const client = read("client");
  const reseller = read("reseller");
  if (client.derived || reseller.derived) {
    assert.ok(client.derived === reseller.derived || !(client.derived ? reseller : client).value, "one mode per variant");
    const a = client.value ?? reseller.value ?? "0";
    const b = reseller.value ?? client.value ?? "0";
    await c.query(
      `UPDATE product_variants SET price_base_mode = 'derived', price_base_usd = NULL,
         markup_bolivia_client_pct = $2, markup_foreign_client_pct = $2,
         markup_bolivia_reseller_pct = $3, markup_foreign_reseller_pct = $3 WHERE id = $1`,
      [variantId, a, b],
    );
  } else if (client.value !== null || reseller.value !== null) {
    await c.query(`UPDATE product_variants SET (${FIXED_PRICE_PAIR_COLUMNS}) = (${fixedPricePairSql("$2", "$3")}) WHERE id = $1`, [
      variantId, client.value, reseller.value,
    ]);
  }
}

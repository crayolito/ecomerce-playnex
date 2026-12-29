/** Shared fixtures for the USD wallet suites. */
import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Pool, PoolClient } from "pg";
import {
  ensureSchemaOnce,
  openHarnessPool,
  resolveTestDatabaseUrl,
} from "../../scripts/pg-test-harness.mjs";
import { addDecimals } from "../../src/features/payments/lib/refund-state.ts";

export const MIGRATION_0053 = "db/migrations/0053_wallet_usd.sql";

export function migration0053(): { up: string; down: string } {
  const [up = "", down = ""] = readFileSync(join(process.cwd(), MIGRATION_0053), "utf8").split(
    "-- migrate:down",
  );
  return { up, down };
}

export async function openWalletPool(): Promise<Pool> {
  const url = resolveTestDatabaseUrl();
  assert.ok(url);
  ensureSchemaOnce(url);
  return openHarnessPool(url);
}

/**
 * Returns the schema to its pre-0053 state inside the caller's rolled-back TX.
 * Concurrency suites leave committed USD rows behind, so they are cleared first.
 */
export async function revertToLegacyWallet(c: PoolClient): Promise<void> {
  await c.query(`ALTER TABLE wallet_ledger DISABLE TRIGGER trg_wallet_ledger_append_only`);
  await c.query(`DELETE FROM wallet_ledger`);
  await c.query(`ALTER TABLE wallet_ledger ENABLE TRIGGER trg_wallet_ledger_append_only`);
  await c.query(`UPDATE wallets SET balance = 0, balance_usd = 0`);
  await c.query(migration0053().down);
}

export async function seedUser(c: PoolClient, role: "customer" | "admin" = "customer"): Promise<string> {
  const row = await c.query<{ id: string }>(
    `INSERT INTO users (email, password_hash, role, created_at)
     VALUES ($1, 'x', $2, now() - interval '30 days') RETURNING id`,
    [`wu-${randomUUID().slice(0, 8)}@example.com`, role],
  );
  return row.rows[0].id;
}

export async function credit(c: PoolClient, userId: string, signedUsd: string): Promise<void> {
  await c.query(`INSERT INTO wallets (user_id) VALUES ($1) ON CONFLICT (user_id) DO NOTHING`, [userId]);
  await c.query(
    `INSERT INTO wallet_ledger (user_id, entry_type, amount_usd, idempotency_key, note, created_by)
     VALUES ($1, 'admin_adjustment', $2::numeric, $3, 'fixture', $1)`,
    [userId, signedUsd, `fx-${randomUUID()}`],
  );
}

export async function balanceUsd(db: Pool | PoolClient, userId: string): Promise<string> {
  const row = await db.query<{ b: string }>(
    `SELECT balance_usd::text AS b FROM wallets WHERE user_id = $1`,
    [userId],
  );
  return row.rows[0]?.b ?? "0.00";
}

export async function publishRate(c: PoolClient, rate: string): Promise<void> {
  await c.query(
    `INSERT INTO exchange_rates (base_currency, quote_currency, rate, created_at)
     VALUES ('USD', 'BOB', $1::numeric,
       GREATEST(clock_timestamp(), COALESCE((SELECT max(created_at) FROM exchange_rates), now()) + interval '1 second'))`,
    [rate],
  );
}

export async function seedOrder(
  c: PoolClient,
  opts: {
    userId: string;
    currency: "BOB" | "USD";
    lines: string[];
    fx?: string;
    discount?: string;
    paidBob?: string;
  },
): Promise<{ orderId: string; itemIds: string[]; paymentId: string; conversationId: string; total: string }> {
  const subtotal = opts.lines.reduce((acc, value) => addDecimals(acc, value), "0.00");
  const paid = opts.paidBob !== undefined;
  await c.query(`UPDATE payment_methods SET is_enabled = true WHERE code IN ('wallet', 'qr_bob')`);
  const order = await c.query<{ id: string; total: string }>(
    `INSERT INTO orders (
       user_id, buyer_type, access_token_hash, status, currency, subtotal,
       discount_total, total, expires_at, price_audience, fx_rate_to_bob
     ) VALUES ($1, 'customer', $2, $3, $4, $5::numeric, $6::numeric,
       $5::numeric - $6::numeric, now() + interval '20 minutes', 'client', $7::numeric)
     RETURNING id, total::text AS total`,
    [
      opts.userId,
      createHash("sha256").update(randomUUID()).digest(),
      paid ? "paid" : "pending_payment",
      opts.currency,
      subtotal,
      opts.discount ?? "0",
      opts.fx ?? "10.000000",
    ],
  );
  const { id: orderId, total } = order.rows[0];
  const productId = randomUUID();
  await c.query(`INSERT INTO products (id, title, slug, status) VALUES ($1, $2, $3, 'active')`, [
    productId,
    `P ${productId}`,
    `p-${productId}`,
  ]);
  const variantId = randomUUID();
  await c.query(
    `INSERT INTO product_variants (id, product_id, name, fulfillment_type, price_mode, list_price, is_enabled)
     VALUES ($1, $2, 'v', 'own_stock', 'fixed', 10, true)`,
    [variantId, productId],
  );
  const itemIds: string[] = [];
  for (const line of opts.lines) {
    const item = await c.query<{ id: string }>(
      `INSERT INTO order_items (order_id, variant_id, product_title, variant_name, fulfillment_type,
         quantity, list_price, unit_price, line_total)
       VALUES ($1, $2, 'P', 'v', 'own_stock', 1, $3::numeric, $3::numeric, $3::numeric) RETURNING id`,
      [orderId, variantId, line],
    );
    itemIds.push(item.rows[0].id);
  }
  if (!paid) return { orderId, itemIds, paymentId: "", conversationId: "", total };
  const payment = await c.query<{ id: string }>(
    `INSERT INTO payments (order_id, method_code, status, currency, amount_expected,
       amount_received, amount_bob, confirmed_at)
     VALUES ($1, 'qr_bob', 'confirmed', $2, $3::numeric, $3::numeric, $4::numeric, now()) RETURNING id`,
    [orderId, opts.currency, total, opts.paidBob],
  );
  const conversation = await c.query<{ id: string }>(
    `INSERT INTO conversations (user_id, order_id, topic, status)
     VALUES ($1, $2, 'order_issue', 'open') RETURNING id`,
    [opts.userId, orderId],
  );
  return { orderId, itemIds, paymentId: payment.rows[0].id, conversationId: conversation.rows[0].id, total };
}

export async function seedLegacyRefund(
  c: PoolClient,
  fixture: { orderId: string; paymentId: string },
  itemId: string,
  amountBob: string,
): Promise<string> {
  const row = await c.query<{ id: string }>(
    `INSERT INTO refunds (order_id, payment_id, order_item_id, amount_bob, destination, status)
     VALUES ($1, $2, $3, $4::numeric, 'wallet', 'requested') RETURNING id`,
    [fixture.orderId, fixture.paymentId, itemId, amountBob],
  );
  return row.rows[0].id;
}

export async function seedTopup(
  c: PoolClient,
  userId: string,
  opts: { status: "created" | "review"; nowMs?: number },
): Promise<string> {
  const nowMs = opts.nowMs ?? Date.now();
  const row = await c.query<{ id: string }>(
    `INSERT INTO wallet_topups (user_id, amount_bob, base_usdt, amount_usdt_expected, fx_rate_to_bob,
       note_code, status, token_hash, provider_ref, review_reason, expires_at, created_at)
     VALUES ($1, 100.00, 14.37, 14.37123, 6.96, 'PX7K2', $2, $3, $4, $5, $6, $7) RETURNING id`,
    [
      userId,
      opts.status,
      randomUUID(),
      opts.status === "review" ? `ref-${randomUUID()}` : null,
      opts.status === "review" ? "monto_alto" : null,
      new Date(nowMs + 15 * 60_000).toISOString(),
      new Date(nowMs).toISOString(),
    ],
  );
  return row.rows[0].id;
}

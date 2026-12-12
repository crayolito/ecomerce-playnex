/**
 * Z5 — planes de prueba (AC-V47): `is_trial` viaja en `additional_fields` y la
 * vista de disponibilidad lo excluye del público (demo controlada, no catálogo).
 */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, test } from "node:test";
import type { Pool } from "pg";
import {
  ensureSchemaOnce,
  isHappyPathAvailable,
  openHarnessPool,
  resolveTestDatabaseUrl,
  withTestTransaction,
} from "../../scripts/pg-test-harness.mjs";

const hasDb = isHappyPathAvailable();
const PROVIDER = "zonamovie";
let sharedPool: Pool | null = null;

async function pool(): Promise<Pool> {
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

async function isVariantAvailable(isTrial: boolean): Promise<boolean> {
  const p = await pool();
  return withTestTransaction(p, async (c) => {
    await c.query(`DELETE FROM provider_accounts WHERE provider = $1`, [PROVIDER]);
    await c.query(
      `INSERT INTO provider_accounts
         (provider, display_name, enabled, cost_currency, credits_usd_rate, balance_amount,
          low_balance_threshold, sync_interval_minutes, stale_after_intervals, has_webhooks)
       VALUES ($1, 'ZonaMovie', true, 'CREDITS', '0.01', 100, 10, 30, 3, false)`,
      [PROVIDER],
    );
    await c.query(`INSERT INTO provider_sync_runs (provider, status, finished_at) VALUES ($1, 'ok', now())`, [
      PROVIDER,
    ]);
    const providerVariantId = randomUUID();
    await c.query(
      `INSERT INTO provider_variants
         (id, provider, external_price_id, cost, is_active, additional_fields, validation_status)
       VALUES ($1, $2, $3, 0.1, true, $4::jsonb, 'valid')`,
      [providerVariantId, PROVIDER, `plan-${providerVariantId}`, JSON.stringify({ is_trial: isTrial })],
    );
    const productId = randomUUID();
    await c.query(`INSERT INTO products (id, title, slug, status) VALUES ($1, 'P', $2, 'active')`, [
      productId,
      `p-${productId}`,
    ]);
    const variantId = randomUUID();
    await c.query(
      `INSERT INTO product_variants
         (id, product_id, name, fulfillment_type, provider_variant_id, price_mode,
          list_price, is_enabled)
       VALUES ($1, $2, 'v', 'provider_code', $3, 'fixed', 10, true)`,
      [variantId, productId, providerVariantId],
    );
    const row = await c.query<{ is_available: boolean }>(
      `SELECT is_available FROM v_variant_availability WHERE variant_id = $1`,
      [variantId],
    );
    return row.rows[0]?.is_available === true;
  });
}

test("plan de prueba no se publica aunque el proveedor esté sano", { skip: !hasDb }, async () => {
  assert.equal(await isVariantAvailable(true), false);
});

test("plan normal con proveedor sano sí se publica", { skip: !hasDb }, async () => {
  assert.equal(await isVariantAvailable(false), true);
});

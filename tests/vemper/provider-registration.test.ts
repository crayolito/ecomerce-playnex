import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { after, test } from "node:test";
import type { Pool } from "pg";
import {
  ensureSchemaOnce,
  isHappyPathAvailable,
  openHarnessPool,
  resolveTestDatabaseUrl,
  withTestTransaction,
} from "../../scripts/pg-test-harness.mjs";

/**
 * C2 — registro de proveedores (AC-V32): el alta vive en `provider_accounts`
 * vía `upsertProviderAccount` (action admin), la clave primaria es `provider`
 * y un proveedor sin fila no puede vender (INV-17, cubierto por la vista).
 */
const hasDb = isHappyPathAvailable();
let sharedPool: Pool | null = null;

async function pool(): Promise<Pool> {
  if (!sharedPool) {
    const url = resolveTestDatabaseUrl();
    assert.ok(url);
    ensureSchemaOnce(url);
    sharedPool = (await openHarnessPool(url)) as unknown as Pool;
  }
  return sharedPool;
}

after(async () => {
  if (sharedPool) await sharedPool.end();
});

test("upsertProviderAccount inserta el registro con defaults fail-closed", { skip: !hasDb }, async () => {
  const db = await pool();
  await withTestTransaction(db, async (c) => {
    const { upsertProviderAccount } = await import(
      "../../src/features/vemper/data/provider-accounts.ts"
    );
    const provider = `test_${randomUUID().slice(0, 8)}`;
    const created = await upsertProviderAccount(c, {
      provider,
      displayName: "Proveedor de prueba",
      costCurrency: "USD",
    });
    assert.equal(created.enabled, false, "el alta nace deshabilitada (fail-closed)");
    assert.equal(created.balanceAmount, null, "sin saldo conocido");
    assert.equal(created.lowBalanceThreshold, null, "sin umbral");
    assert.equal(created.creditsUsdRate, null, "sin tasa (no aplica en USD)");

    const row = await c.query<{ has_webhooks: boolean; idempotency_window_seconds: number | null }>(
      `SELECT has_webhooks, idempotency_window_seconds FROM provider_accounts WHERE provider = $1`,
      [provider],
    );
    assert.equal(row.rows[0].has_webhooks, false, "capacidades se declaran aparte");
  });
});

test("upsertProviderAccount actualiza display_name y capacidades sin pisar saldo", { skip: !hasDb }, async () => {
  const db = await pool();
  await withTestTransaction(db, async (c) => {
    const { upsertProviderAccount } = await import(
      "../../src/features/vemper/data/provider-accounts.ts"
    );
    const provider = `test_${randomUUID().slice(0, 8)}`;
    await upsertProviderAccount(c, {
      provider,
      displayName: "Antiguo",
      costCurrency: "CREDITS",
      creditsUsdRate: "0.500000",
      hasWebhooks: false,
    });
    await c.query(
      `UPDATE provider_accounts SET balance_amount = 42, low_balance_threshold = 5 WHERE provider = $1`,
      [provider],
    );

    const updated = await upsertProviderAccount(c, {
      provider,
      displayName: "Nuevo",
      costCurrency: "CREDITS",
      creditsUsdRate: "0.750000",
      hasWebhooks: true,
      idempotencyWindowSeconds: 600,
    });
    assert.equal(updated.displayName, "Nuevo");
    assert.equal(Number(updated.balanceAmount), 42, "el saldo NO se pisa en el alta");
    assert.equal(Number(updated.lowBalanceThreshold), 5);
    assert.equal(updated.hasWebhooks, true);
    assert.equal(updated.idempotencyWindowSeconds, 600);
    assert.equal(updated.creditsUsdRate, "0.750000");
  });
});

test("upsertProviderAccount rechaza provider con formato inválido", { skip: !hasDb }, async () => {
  const db = await pool();
  await withTestTransaction(db, async (c) => {
    const { upsertProviderAccount } = await import(
      "../../src/features/vemper/data/provider-accounts.ts"
    );
    await assert.rejects(
      () =>
        upsertProviderAccount(c, {
          provider: "Mala-Clave!",
          displayName: "x",
          costCurrency: "USD",
        }),
      /provider inválido/i,
    );
  });
});

test("un proveedor sin registro no vende: la vista oculta su variante (INV-17)", { skip: !hasDb }, async () => {
  const db = await pool();
  await withTestTransaction(db, async (c) => {
    const productId = randomUUID();
    await c.query(
      `INSERT INTO products (id, title, slug, status) VALUES ($1, 'P', $2, 'active')`,
      [productId, `p-${productId}`],
    );
    const providerVariantId = randomUUID();
    const provider = `ghost_${randomUUID().slice(0, 8)}`;
    await c.query(
      `INSERT INTO provider_variants (id, provider, external_price_id, cost, is_active, validation_status)
       VALUES ($1, $2, $3, 1, true, 'valid')`,
      [providerVariantId, provider, `ext-${providerVariantId}`],
    );
    const variantId = randomUUID();
    await c.query(
      `INSERT INTO product_variants
         (id, product_id, name, fulfillment_type, provider_variant_id, price_mode,
          list_price, cost_amount, cost_currency, is_enabled)
       VALUES ($1, $2, 'v', 'provider_code', $3, 'commission', 10, 1, 'USD', true)`,
      [variantId, productId, providerVariantId],
    );

    const view = await c.query<{ is_available: boolean }>(
      `SELECT is_available FROM v_variant_availability WHERE variant_id = $1`,
      [variantId],
    );
    assert.equal(view.rows[0].is_available, false, "sin fila en provider_accounts = oculto");
  });
});

// El helper usa bytes cripto para slugs; se referencia para no perder el import tipado.
void randomBytes;

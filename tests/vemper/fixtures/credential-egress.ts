/**
 * Helpers compartidos de los tests de egreso de credenciales del webhook
 * (`secretos-en-reposo`). Vive fuera de `*.test.ts` para que el contrato de
 * persistencia y la sección de seguridad usen la MISMA semilla, el MISMO
 * keyring efímero y el MISMO barrido: dos copias medirían cosas distintas.
 *
 * El keyring se genera en el proceso y se setea/restaura en
 * `PLAYNEX_DATA_KEYRING`; nunca se lee `.env` (regla dura).
 */
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import type { Pool, PoolClient } from "pg";
import {
  ensureSchemaOnce,
  isHappyPathAvailable,
  openHarnessPool,
  resolveTestDatabaseUrl,
} from "../../../scripts/pg-test-harness.mjs";

export const VEMPER = "vemper";

/** Keyring efímero: misma forma que `PLAYNEX_DATA_KEYRING` (v1 + kid + 32 bytes). */
export const KEYRING = Buffer.concat([Buffer.from([1]), Buffer.from([1]), randomBytes(32)]).toString("base64");

export const hasDb = isHappyPathAvailable();

let sharedPool: Pool | null = null;

/** Pool único por archivo de test (Node corre cada archivo en su proceso). */
export async function getPool(): Promise<Pool> {
  if (!sharedPool) {
    const url = resolveTestDatabaseUrl();
    assert.ok(url);
    ensureSchemaOnce(url);
    sharedPool = await openHarnessPool(url);
  }
  return sharedPool;
}

export async function closePool(): Promise<void> {
  if (sharedPool) {
    await sharedPool.end();
    sharedPool = null;
  }
}

/** Setea/restaura `PLAYNEX_DATA_KEYRING` alrededor de una llamada (AC-KEY-1). */
export async function withKeyring<T>(value: string | undefined, fn: () => Promise<T>): Promise<T> {
  const previous = process.env.PLAYNEX_DATA_KEYRING;
  if (value === undefined) delete process.env.PLAYNEX_DATA_KEYRING;
  else process.env.PLAYNEX_DATA_KEYRING = value;
  try {
    return await fn();
  } finally {
    if (previous === undefined) delete process.env.PLAYNEX_DATA_KEYRING;
    else process.env.PLAYNEX_DATA_KEYRING = previous;
  }
}

/** El caso de uso recibe un `Pool`; dentro de una TX de test basta su `query`. */
export function dbAdapter(c: PoolClient): Pool {
  return { query: c.query.bind(c) } as unknown as Pool;
}

export type SeededIntent = {
  productId: string;
  providerVariantId: string;
  variantId: string;
  orderId: string;
  orderItemId: string;
  providerOrderId: string;
};

/** Semilla mínima de un intent de proveedor Vemper listo para webhook `completed`. */
export async function seedIntent(c: PoolClient, externalOrderId: string): Promise<SeededIntent> {
  const productId = randomUUID();
  await c.query(`INSERT INTO products (id, title, slug, status) VALUES ($1, 'P', $2, 'active')`, [
    productId,
    `p-${productId}`,
  ]);
  const providerVariantId = randomUUID();
  await c.query(
    `INSERT INTO provider_variants (id, provider, external_price_id, cost, is_active)
     VALUES ($1, $2, $3, 0.1, true)`,
    [providerVariantId, VEMPER, `price-${providerVariantId}`],
  );
  const variantId = randomUUID();
  await c.query(
    `INSERT INTO product_variants
       (id, product_id, name, fulfillment_type, provider_variant_id, price_mode, list_price, is_enabled)
     VALUES ($1, $2, 'v', 'provider_code', $3, 'fixed', 10, true)`,
    [variantId, productId, providerVariantId],
  );
  const orderId = randomUUID();
  await c.query(
    `INSERT INTO orders
       (id, buyer_type, guest_email, status, price_audience, fx_rate_to_bob, subtotal, total, paid_at)
     VALUES ($1, 'guest', $2, 'paid', 'client', 1, 10, 10, now())`,
    [orderId, `g-${orderId}@test.local`],
  );
  const orderItemId = randomUUID();
  await c.query(
    `INSERT INTO order_items
       (id, order_id, variant_id, product_title, variant_name, fulfillment_type,
        quantity, list_price, unit_price, line_total, fulfillment_status)
     VALUES ($1, $2, $3, 'Producto', 'Variante', 'provider_code', 1, 10, 10, 10, 'pending')`,
    [orderItemId, orderId, variantId],
  );
  const providerOrderId = randomUUID();
  await c.query(
    `INSERT INTO provider_orders
       (id, order_item_id, provider, status, idempotency_key, external_order_id, retry_count)
     VALUES ($1, $2, $3, 'unknown', $4, $5, 1)`,
    [providerOrderId, orderItemId, VEMPER, `${orderItemId}-1`, externalOrderId],
  );
  return { productId, providerVariantId, variantId, orderId, orderItemId, providerOrderId };
}

export function completedBody(externalOrderId: string, code: string, pin: string): string {
  return JSON.stringify({
    order_id: externalOrderId,
    status: "completed",
    gift_cards: [{ code, pin, value: "10.00", currency: "USD" }],
  });
}

/**
 * Barrido centinela sobre TODAS las tablas base de `public` (AC-CENT-1a).
 * `bytea` queda fuera a propósito: el único bytea con contenido entregable es
 * `deliveries.content_enc`, que se verifica descifrado con el keyring. Se
 * excluye `schema_migrations` (metadato del runner, no tabla de negocio).
 */
export async function sweepSentinels(c: PoolClient, sentinels: string[]): Promise<string[]> {
  const columns = await c.query<{ table_name: string; column_name: string }>(
    `SELECT c.table_name, c.column_name
       FROM information_schema.columns c
       JOIN information_schema.tables t
         ON t.table_schema = c.table_schema AND t.table_name = c.table_name
      WHERE c.table_schema = 'public'
        AND t.table_type = 'BASE TABLE'
        AND c.data_type IN ('text', 'character varying', 'json', 'jsonb')
        AND c.table_name <> 'schema_migrations'
      ORDER BY c.table_name, c.column_name`,
  );
  const hits: string[] = [];
  for (const sentinel of sentinels) {
    for (const { table_name, column_name } of columns.rows) {
      const found = await c.query<{ n: string }>(
        `SELECT count(*)::text AS n
           FROM "public"."${table_name}"
          WHERE "${column_name}"::text LIKE $1`,
        [`%${sentinel}%`],
      );
      if (found.rows[0].n !== "0") hits.push(`${table_name}.${column_name}`);
    }
  }
  return hits;
}

/** Espía stdout/stderr de la app durante la request (AC-CENT-1d). */
export async function withConsoleSpy<T>(fn: () => Promise<T>): Promise<{ out: T; lines: string[] }> {
  const lines: string[] = [];
  const originals = { log: console.log, warn: console.warn, error: console.error };
  const spy = (...args: unknown[]) => {
    lines.push(
      args
        .map((arg) => {
          if (typeof arg === "string") return arg;
          try {
            return JSON.stringify(arg) ?? String(arg);
          } catch {
            return String(arg);
          }
        })
        .join(" "),
    );
  };
  console.log = spy;
  console.warn = spy;
  console.error = spy;
  try {
    return { out: await fn(), lines };
  } finally {
    console.log = originals.log;
    console.warn = originals.warn;
    console.error = originals.error;
  }
}

/** Borra lo sembrado por un test con datos COMMITEADOS (la concurrencia no usa TX de test). */
export async function cleanupSeed(pool: Pool, seed: SeededIntent, eventId: string): Promise<void> {
  await pool.query(`DELETE FROM webhook_events WHERE source = $1 AND event_id = $2`, [VEMPER, eventId]);
  await pool.query(`DELETE FROM deliveries WHERE order_item_id = $1`, [seed.orderItemId]);
  await pool.query(`DELETE FROM provider_orders WHERE id = $1`, [seed.providerOrderId]);
  await pool.query(`DELETE FROM order_items WHERE id = $1`, [seed.orderItemId]);
  await pool.query(`DELETE FROM orders WHERE id = $1`, [seed.orderId]);
  await pool.query(`DELETE FROM product_variants WHERE id = $1`, [seed.variantId]);
  await pool.query(`DELETE FROM provider_variants WHERE id = $1`, [seed.providerVariantId]);
  await pool.query(`DELETE FROM products WHERE id = $1`, [seed.productId]);
}

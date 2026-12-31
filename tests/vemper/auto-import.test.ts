/**
 * AC-CAT-5 (D-2) — auto-import de ítems nuevos posteriores al baseline contra
 * la BD de test. El primer sync ok no importa; el siguiente crea oculto y
 * `is_new`, y los syncs posteriores no duplican. Central One sin imagen no se
 * rechaza (S3: fallback de tienda).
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
} from "../../scripts/pg-test-harness.mjs";
import { runProviderSync } from "../../src/features/vemper/application/sync-catalog.ts";
import type { CentralOneClient } from "../../src/features/vemper/ports/centralone-client.ts";
import type { ProviderCall } from "../../src/features/vemper/domain/error-classification.ts";

const hasDb = isHappyPathAvailable();
const PROVIDER = "centralone";
let sharedPool: Pool | null = null;

async function db(): Promise<Pool> {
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

async function seedAccount(c: Pool, provider: string): Promise<void> {
  await c.query(
    `INSERT INTO provider_accounts
       (provider, display_name, enabled, cost_currency, balance_amount, low_balance_threshold,
        sync_interval_minutes, stale_after_intervals)
     VALUES ($1, $1, true, 'USD', 100, 5, 30, 3)`,
    [provider],
  );
}

async function cleanup(c: Pool, provider: string): Promise<void> {
  const products = await c.query<{ product_id: string }>(
    `SELECT DISTINCT v.product_id FROM product_variants v
     JOIN provider_variants pv ON pv.id = v.provider_variant_id WHERE pv.provider = $1`,
    [provider],
  );
  await c.query(
    `DELETE FROM product_variants v USING provider_variants pv
     WHERE v.provider_variant_id = pv.id AND pv.provider = $1`,
    [provider],
  );
  for (const row of products.rows) {
    await c.query(`DELETE FROM products WHERE id = $1`, [row.product_id]);
  }
  await c.query(`DELETE FROM provider_sync_runs WHERE provider = $1`, [provider]);
  await c.query(`DELETE FROM provider_variants WHERE provider = $1`, [provider]);
  await c.query(`DELETE FROM provider_categories WHERE provider = $1`, [provider]).catch(() => undefined);
  await c.query(`DELETE FROM provider_accounts WHERE provider = $1`, [provider]);
}

const ok = (body: unknown): ProviderCall<unknown> => ({ ok: true, status: 200, body });

function fakeClient(
  products: Array<Record<string, unknown>>,
): Pick<CentralOneClient, "listCatalog" | "getBalance"> {
  return {
    getBalance: async () => ok({ balance: 100 }),
    listCatalog: async () => ok({ items: products }),
  };
}

function centralOneProduct(input: { id: string; price: number; type?: "text" | "select" }): Record<string, unknown> {
  const targetSchema =
    input.type === "select"
      ? [
          {
            key: "region",
            label: "Región",
            type: "select",
            required: true,
            options: [
              { value: "latam", label: "LATAM" },
              { value: "na", label: "Norteamérica" },
            ],
          },
        ]
      : [{ key: "player_id", label: "ID de jugador", type: "text", required: true }];
  return {
    product_id: input.id,
    display_name: `Producto ${input.id}`,
    reseller_price: input.price.toFixed(4),
    available_stock: 10,
    in_stock: true,
    status: "active",
    category: "games",
    target_schema: targetSchema,
    // Central One v1 no expone imagen: el sync debe aceptarlo con fallback.
  };
}

test("AC-CAT-5: el primer sync es baseline y no importa; el siguiente crea oculto y no duplica", { skip: !hasDb }, async () => {
  const provider = PROVIDER;
  const c = await db();
  try {
    await c.query(`DELETE FROM provider_sync_runs WHERE provider = $1`, [provider]);
    await c.query(`DELETE FROM provider_accounts WHERE provider = $1`, [provider]);
    await cleanup(c, provider);
    await seedAccount(c, provider);

    const first = await runProviderSync({
      pool: c,
      client: fakeClient([centralOneProduct({ id: "prod-1", price: 2 })]),
      provider,
      correlationId: "test-auto-1",
    });
    assert.equal(first.status, "ok", first.error ?? "");

    const afterBaseline = await c.query<{ count: string }>(
      `SELECT count(*)::text AS count FROM product_variants v
       JOIN provider_variants pv ON pv.id = v.provider_variant_id WHERE pv.provider = $1`,
      [provider],
    );
    assert.equal(afterBaseline.rows[0].count, "0");

    const second = await runProviderSync({
      pool: c,
      client: fakeClient([
        centralOneProduct({ id: "prod-1", price: 2 }),
        centralOneProduct({ id: "prod-2", price: 3, type: "select" }),
      ]),
      provider,
      correlationId: "test-auto-2",
      forced: true,
    });
    assert.equal(second.status, "ok", second.error ?? "");

    const imported = await c.query<{ status: string; is_new: boolean }>(
      `SELECT p.status, p.is_new FROM product_variants v
       JOIN provider_variants pv ON pv.id = v.provider_variant_id
       JOIN products p ON p.id = v.product_id
       WHERE pv.provider = $1 AND pv.external_price_id = 'prod-2'`,
      [provider],
    );
    assert.deepEqual(imported.rows, [{ status: "hidden", is_new: true }]);

    // Sin imagen no invalida el ítem de Central One y el select se mapea a input_schema.
    const mirror = await c.query<{
      validation_status: string;
      external_product_id: string;
      variant_schema: unknown;
      product_schema: unknown;
    }>(
      `SELECT pv.validation_status, pv.external_product_id,
              v.input_schema AS variant_schema, p.input_schema AS product_schema
         FROM provider_variants pv
         JOIN product_variants v ON v.provider_variant_id = pv.id
         JOIN products p ON p.id = v.product_id
        WHERE pv.provider = $1 AND pv.external_price_id = 'prod-2'`,
      [provider],
    );
    assert.equal(mirror.rows[0].validation_status, "valid");
    assert.equal(mirror.rows[0].external_product_id, "prod-2");
    const expectedSchema = [
      {
        key: "region",
        label: "Región",
        required: true,
        type: "select",
        options: [
          { value: "latam", label: "LATAM" },
          { value: "na", label: "Norteamérica" },
        ],
      },
    ];
    assert.deepEqual(mirror.rows[0].variant_schema, expectedSchema);
    assert.deepEqual(mirror.rows[0].product_schema, expectedSchema);

    // Tercer sync con el mismo lote: no duplica.
    const third = await runProviderSync({
      pool: c,
      client: fakeClient([
        centralOneProduct({ id: "prod-1", price: 2 }),
        centralOneProduct({ id: "prod-2", price: 3, type: "select" }),
      ]),
      provider,
      correlationId: "test-auto-3",
      forced: true,
    });
    assert.equal(third.status, "ok", third.error ?? "");
    const total = await c.query<{ count: string }>(
      `SELECT count(*)::text AS count FROM product_variants v
       JOIN provider_variants pv ON pv.id = v.provider_variant_id WHERE pv.provider = $1`,
      [provider],
    );
    assert.equal(total.rows[0].count, "1");
    const audit = await c.query(
      `SELECT 1 FROM audit_log WHERE action = 'provider.products.auto_imported' AND entity_id = $1`,
      [provider],
    );
    assert.ok((audit.rowCount ?? 0) >= 1);
  } finally {
    await cleanup(c, provider);
  }
});

test("AC-CAT-5: un ítem nuevo con título ya usado no rompe el sync; se importa con sufijo", { skip: !hasDb }, async () => {
  const provider = PROVIDER;
  const c = await db();
  let existingProductId: string | null = null;
  try {
    await c.query(`DELETE FROM provider_sync_runs WHERE provider = $1`, [provider]);
    await c.query(`DELETE FROM provider_accounts WHERE provider = $1`, [provider]);
    await cleanup(c, provider);
    await seedAccount(c, provider);

    const first = await runProviderSync({
      pool: c,
      client: fakeClient([centralOneProduct({ id: "col-baseline", price: 2 })]),
      provider,
      correlationId: "test-colision-1",
    });
    assert.equal(first.status, "ok", first.error ?? "");

    const inserted = await c.query<{ id: string }>(
      `INSERT INTO products (title, slug, status, is_new)
       VALUES ($1, $2, 'hidden', false) RETURNING id`,
      ["Producto colision", `colision-${randomUUID().slice(0, 8)}`],
    );
    existingProductId = inserted.rows[0].id;

    const colliding = centralOneProduct({ id: "col-2", price: 3 });
    const second = await runProviderSync({
      pool: c,
      client: fakeClient([
        centralOneProduct({ id: "col-baseline", price: 2 }),
        { ...colliding, display_name: "Producto colision" },
      ]),
      provider,
      correlationId: "test-colision-2",
      forced: true,
    });
    assert.equal(second.status, "ok", second.error ?? "");

    const imported = await c.query<{ title: string; status: string }>(
      `SELECT p.title, p.status FROM product_variants v
       JOIN provider_variants pv ON pv.id = v.provider_variant_id
       JOIN products p ON p.id = v.product_id
       WHERE pv.provider = $1 AND pv.external_price_id = 'col-2'`,
      [provider],
    );
    assert.deepEqual(imported.rows, [{ title: "Producto colision (2)", status: "hidden" }]);
  } finally {
    if (existingProductId) {
      await c.query(`DELETE FROM products WHERE id = $1`, [existingProductId]);
    }
    await cleanup(c, provider);
  }
});

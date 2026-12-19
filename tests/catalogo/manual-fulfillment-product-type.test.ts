import assert from "node:assert/strict";
import test, { after } from "node:test";
import type { Pool } from "pg";
import { randomUUID } from "node:crypto";
import {
  ensureSchemaOnce,
  isHappyPathAvailable,
  openHarnessPool,
  resolveTestDatabaseUrl,
  withTestTransaction,
} from "../../scripts/pg-test-harness.mjs";

const available = isHappyPathAvailable();
const dbTest = available ? test : test.skip;
let sharedPool: Pool | null = null;

async function testPool(): Promise<Pool> {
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

dbTest("manual fulfillment type is product-level and preserves unclassified legacy products", async () => {
  const pool = await testPool();
  await withTestTransaction(pool, async (client) => {
    const insertProduct = async (manualFulfillmentType: string | null) => {
      const { rows } = await client.query<{ id: string }>(
        `INSERT INTO products (title, slug, manual_fulfillment_type)
         VALUES ($1, $2, $3)
         RETURNING id`,
        [`Manual type ${randomUUID()}`, `manual-type-${randomUUID()}`, manualFulfillmentType],
      );
      return rows[0]!.id;
    };

    const expected = [
      ["account_pool", await insertProduct("account_pool")],
      ["code_pool", await insertProduct("code_pool")],
      ["manual_topup", await insertProduct("manual_topup")],
      [null, await insertProduct(null)],
    ] as const;
    const persisted = await client.query<{
      id: string;
      manual_fulfillment_type: string | null;
    }>(
      `SELECT id, manual_fulfillment_type
         FROM products
        WHERE id = ANY($1::uuid[])
        ORDER BY manual_fulfillment_type NULLS LAST`,
      [expected.map(([, id]) => id)],
    );
    assert.deepEqual(
      persisted.rows.map(({ manual_fulfillment_type: type }) => type),
      ["account_pool", "code_pool", "manual_topup", null],
    );

    await client.query("SAVEPOINT invalid_manual_type");
    await assert.rejects(
      () => insertProduct("unknown"),
      /ck_products_manual_fulfillment_type/,
    );
    await client.query("ROLLBACK TO SAVEPOINT invalid_manual_type");
  });
});

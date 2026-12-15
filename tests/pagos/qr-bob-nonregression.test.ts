/**
 * U7 — no regresión de `qr_bob`: el flujo manual por payload de texto sigue
 * creando el pago, persistiendo `qr_payload` y devolviendo `fixedQr: null`.
 */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, test } from "node:test";
import type { Pool, PoolClient } from "pg";
import {
  ensureSchemaOnce,
  isHappyPathAvailable,
  openHarnessPool,
  resolveTestDatabaseUrl,
  withTestTransaction,
} from "../../scripts/pg-test-harness.mjs";
import { startOrderPayment } from "../../src/features/checkout/lib/order-payment.ts";
import { generateOpaqueToken } from "../../src/lib/tokens/opaque-token.ts";

let sharedPool: Pool | null = null;

async function testPool(): Promise<Pool> {
  if (!isHappyPathAvailable()) throw new Error("playnex_test no disponible");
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

function savepointPool(c: PoolClient): {
  connect: () => Promise<PoolClient>;
  query: PoolClient["query"];
} {
  const wrapper = {
    query: (text: string, params?: unknown[]) => {
      if (text === "BEGIN") return c.query("SAVEPOINT qr_bob_nonregression");
      if (text === "COMMIT") return c.query("RELEASE SAVEPOINT qr_bob_nonregression");
      if (text === "ROLLBACK") return c.query("ROLLBACK TO SAVEPOINT qr_bob_nonregression");
      return c.query(text, params);
    },
    release: () => {},
  };
  return {
    connect: async () => wrapper as unknown as PoolClient,
    query: ((text: string, params?: unknown[]) => c.query(text, params)) as PoolClient["query"],
  };
}

test("U7: qr_bob conserva displayPayload de texto, provider_ref y fixedQr null", async (t) => {
  if (!isHappyPathAvailable()) {
    t.skip("playnex_test no disponible");
    return;
  }
  await withTestTransaction(await testPool(), async (c) => {
    await c.query(`UPDATE payment_methods SET is_enabled = true WHERE code = 'qr_bob'`);
    const { plaintext, hash } = generateOpaqueToken();
    const order = await c.query<{ id: string }>(
      `INSERT INTO orders (
         user_id, guest_email, buyer_type, access_token_hash, status,
         currency, subtotal, discount_total, total, expires_at, created_ip,
         price_audience, fx_rate_to_bob
       ) VALUES (
         NULL, 'guest@test.local', 'guest', $1, 'pending_payment',
         'BOB', 12.50, 0, 12.50, now() + interval '20 minutes', NULL,
         'client', 6.960000
       ) RETURNING id`,
      [hash],
    );

    const payment = await startOrderPayment(
      { pool: savepointPool(c) },
      { token: plaintext, methodCode: "qr_bob", correlationId: randomUUID() },
    );
    assert.equal(payment.methodCode, "qr_bob");
    assert.equal(payment.fixedQr, null);
    assert.ok(payment.displayPayload?.startsWith("QR_BOB|12.50|manual-qr:"));
    assert.ok(payment.displayPayload?.includes(payment.paymentId));

    const row = await c.query<{ qr_payload: string | null; provider_ref: string | null }>(
      `SELECT qr_payload, provider_ref FROM payments WHERE id = $1`,
      [payment.paymentId],
    );
    assert.equal(row.rows[0]!.qr_payload, payment.displayPayload);
    assert.equal(row.rows[0]!.provider_ref, `manual-qr:${payment.paymentId}`);
    assert.equal(order.rows[0]!.id.length > 0, true);
  });
});

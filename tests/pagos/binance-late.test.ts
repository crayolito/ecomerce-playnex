/**
 * AC-LP-07 (Binance): webhook con pedido expirado responde handled:true y
 * persiste late_confirmed sin order.paid.
 */
import assert from "node:assert/strict";
import { createHash, createSign, generateKeyPairSync, randomUUID } from "node:crypto";
import { after, test } from "node:test";
import type { Pool } from "pg";
import {
  ensureSchemaOnce,
  isHappyPathAvailable,
  openHarnessPool,
  resolveTestDatabaseUrl,
  withTestTransaction,
} from "../../scripts/pg-test-harness.mjs";
import { handleBinancePayWebhook } from "../../src/features/payments/lib/binance-webhook.ts";
import type { BinancePayConfig } from "../../src/features/payments/lib/binance-config.ts";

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

const gated = !isHappyPathAvailable();
const NOW = new Date("2026-12-15T12:00:00.000Z");

test(
  "webhook Binance con pedido expirado devuelve handled true y pago late_confirmed",
  { skip: gated },
  async () => {
    const pool = await testPool();
    await withTestTransaction(pool, async (c) => {
      const { publicKey, privateKey } = generateKeyPairSync("rsa", {
        modulusLength: 2048,
        publicKeyEncoding: { type: "spki", format: "pem" },
        privateKeyEncoding: { type: "pkcs8", format: "pem" },
      });
      const hash = createHash("sha256").update(randomUUID()).digest();
      const order = await c.query<{ id: string }>(
        `INSERT INTO orders (
           guest_email, buyer_type, access_token_hash, status, currency,
           subtotal, discount_total, total, expires_at, price_audience, fx_rate_to_bob
         ) VALUES ($1, 'guest', $2, 'expired', 'USD', 10, 0, 10,
                   now() - interval '5 minutes', 'client', '6.960000')
         RETURNING id`,
        [`late-bin-${randomUUID().slice(0, 8)}@example.com`, hash],
      );
      const orderId = order.rows[0]!.id;
      const providerRef = `prepay-${randomUUID()}`;
      const pay = await c.query<{ id: string }>(
        `INSERT INTO payments (
           order_id, method_code, status, currency, amount_expected, amount_bob, provider_ref
         ) VALUES ($1, 'binance_pay', 'pending', 'USD', 10, 69.6, $2) RETURNING id`,
        [orderId, providerRef],
      );
      const paymentId = pay.rows[0]!.id;

      const eventId = `evt-${randomUUID()}`;
      const rawBody = JSON.stringify({
        bizType: "PAY",
        bizIdStr: eventId,
        data: JSON.stringify({ prepayId: providerRef }),
      });
      const signature = createSign("RSA-SHA256")
        .update(rawBody)
        .sign(privateKey, "base64");

      const originalFetch = globalThis.fetch;
      let fetchCalls = 0;
      globalThis.fetch = (async () => {
        fetchCalls += 1;
        return new Response(
          JSON.stringify({
            code: "000000",
            msg: "success",
            data: {
              status: "PAID",
              currency: "USD",
              orderAmount: 10,
              totalFee: 0,
            },
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }) as typeof fetch;

      try {
        const config: BinancePayConfig = {
          apiKey: "test-key",
          apiSecret: "test-secret",
          merchantId: "test-merchant",
          webhookPublicKey: publicKey,
          baseUrl: "http://127.0.0.1:9",
        };
        const result = await handleBinancePayWebhook(c, {
          rawBody,
          signatureBase64: signature,
          config,
          clock: { now: () => NOW },
        });
        assert.equal(result.handled, true);
        assert.equal(result.paymentId, paymentId);
        assert.equal(fetchCalls, 1);

        const payRow = await c.query<{ status: string }>(
          `SELECT status FROM payments WHERE id = $1`,
          [paymentId],
        );
        assert.equal(payRow.rows[0]?.status, "late_confirmed");
        const late = await c.query<{ source: string; correlation_id: string; status: string }>(
          `SELECT source, correlation_id, status
             FROM payment_late_confirmations WHERE payment_id = $1`,
          [paymentId],
        );
        assert.equal(late.rows[0]?.source, "webhook");
        assert.equal(late.rows[0]?.correlation_id, eventId);
        assert.equal(late.rows[0]?.status, "open");
        const jobs = await c.query(`SELECT 1 FROM jobs WHERE dedup_key = $1`, [
          `order.paid:${orderId}`,
        ]);
        assert.equal(jobs.rowCount, 0);
        const audit = await c.query<{ actor_type: string; correlation_id: string }>(
          `SELECT actor_type, correlation_id FROM audit_log
            WHERE action = 'payments.late_confirmation.recorded' AND entity_id = $1`,
          [paymentId],
        );
        assert.equal(audit.rows[0]?.actor_type, "webhook");
        assert.equal(audit.rows[0]?.correlation_id, eventId);
      } finally {
        globalThis.fetch = originalFetch;
      }
    });
  },
);

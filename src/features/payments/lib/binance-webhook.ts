import "server-only";
import type { PoolClient } from "pg";
import { FORBIDDEN, VALIDATION_FAILED } from "../../../lib/errors/codes";
import { BusinessError } from "../../../lib/errors/problem";
import type { BinancePayConfig } from "./binance-config";
import {
  binanceQueryMatchesUsdExpectation,
  createBinancePayClient,
} from "./binance-client";
import { confirmPayment } from "./confirm-payment";
import { verifyBinanceWebhookSignature } from "./binance-webhook-verify";

/**
 * Webhook Binance: firma RSA sobre body crudo → idempotencia evento → Query Order → confirm.
 */
export async function handleBinancePayWebhook(
  db: PoolClient,
  input: {
    rawBody: string;
    signatureBase64: string;
    config: BinancePayConfig;
    clock?: { now(): Date };
  },
): Promise<{ handled: boolean; paymentId: string | null }> {
  const ok = verifyBinanceWebhookSignature({
    rawBody: input.rawBody,
    signatureBase64: input.signatureBase64,
    publicKeyPem: input.config.webhookPublicKey,
  });
  if (!ok) throw new BusinessError(FORBIDDEN);

  let parsed: {
    bizType?: string;
    bizId?: string;
    bizIdStr?: string;
    data?: string | Record<string, unknown>;
  };
  try {
    parsed = JSON.parse(input.rawBody) as typeof parsed;
  } catch {
    throw new BusinessError(VALIDATION_FAILED);
  }

  const eventId =
    (typeof parsed.bizIdStr === "string" && parsed.bizIdStr) ||
    (typeof parsed.bizId === "string" && parsed.bizId) ||
    null;
  if (!eventId) throw new BusinessError(VALIDATION_FAILED);

  const inserted = await db.query<{ id: string }>(
    `INSERT INTO webhook_events (source, event_id, event_type, raw_body, payload, payment_id)
     VALUES ('binance_pay', $1, $2, $3, $4::jsonb, NULL)
     ON CONFLICT (source, event_id) DO NOTHING
     RETURNING id::text`,
    [eventId, parsed.bizType ?? null, input.rawBody, input.rawBody],
  );
  // idempotencia: evento ya visto
  if (!inserted.rows[0]) {
    return { handled: true, paymentId: null };
  }

  let dataObj: Record<string, unknown> = {};
  if (typeof parsed.data === "string") {
    try {
      dataObj = JSON.parse(parsed.data) as Record<string, unknown>;
    } catch {
      dataObj = {};
    }
  } else if (parsed.data && typeof parsed.data === "object") {
    dataObj = parsed.data;
  }

  const merchantTradeNo =
    typeof dataObj.merchantTradeNo === "string"
      ? dataObj.merchantTradeNo
      : null;
  const prepayId =
    typeof dataObj.prepayId === "string" ? dataObj.prepayId : null;

  const paymentRes = await db.query<{
    id: string;
    amount_expected: string;
    provider_ref: string | null;
  }>(
    `SELECT id, amount_expected::text AS amount_expected, provider_ref
     FROM payments
     WHERE method_code = 'binance_pay'
       AND (
         ($1::text IS NOT NULL AND provider_ref = $1)
         OR ($2::text IS NOT NULL AND id::text = $2)
       )
     ORDER BY created_at DESC
     LIMIT 1
     FOR UPDATE`,
    [prepayId, merchantTradeNo],
  );
  const payment = paymentRes.rows[0];
  if (!payment) {
    return { handled: false, paymentId: null };
  }

  await db.query(
    `UPDATE webhook_events SET payment_id = $2 WHERE id = $1::bigint`,
    [inserted.rows[0].id, payment.id],
  );

  const client = createBinancePayClient(input.config);
  const queryRef = payment.provider_ref ?? prepayId;
  if (!queryRef) return { handled: false, paymentId: payment.id };
  const query = await client.queryOrder(queryRef);
  if (
    !binanceQueryMatchesUsdExpectation({
      query,
      expectedUsdAmount: payment.amount_expected,
    })
  ) {
    return { handled: false, paymentId: payment.id };
  }

  await confirmPayment(db, {
    paymentId: payment.id,
    amountReceived: payment.amount_expected,
    rawConfirmation: { webhook: parsed, query },
    clock: input.clock,
  });
  return { handled: true, paymentId: payment.id };
}

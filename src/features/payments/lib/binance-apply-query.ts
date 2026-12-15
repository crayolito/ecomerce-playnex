import "server-only";
import type { PoolClient } from "pg";
import { INTERNAL_ERROR, ORDER_NOT_FOUND } from "../../../lib/errors/codes";
import { BusinessError } from "../../../lib/errors/problem";
import {
  type PaymentFailureReason,
} from "./amount-match";
import { binanceQueryMatchesUsdExpectation } from "./binance-client";
import type { BinanceQueryOrderResult } from "./binance-client";
import { confirmPayment, type ConfirmPaymentResult } from "./confirm-payment";
import {
  consolePaymentMismatchSink,
  type PaymentMismatchSink,
} from "./payment-mismatch-log";

export type ApplyBinanceQueryResult =
  | { result: "NOT_YET" }
  | {
      result: "MATCH";
      alreadyConfirmed: boolean;
      outcome: ConfirmPaymentResult["outcome"];
      lateConfirmationId: string | null;
    }
  | {
      result: "MISMATCH";
      reason: PaymentFailureReason;
      /** `false` cuando el pago ya estaba en revisión (replay idempotente). */
      transitioned: boolean;
    };

/**
 * Único punto de aplicación del resultado de `Query Order` (webhook y poll).
 *
 * - `NOT_YET`: no toca nada; el poll reintenta.
 * - `MISMATCH`: `payments.status='mismatch'` + `failure_reason` y
 *   `orders.needs_attention=true` en la MISMA TX del caller. Nunca confirma,
 *   nunca escribe `amount_received`, nunca emite `order.paid`.
 * - `MATCH`: confirma por `confirmPayment` (misma TX); si el pedido no es
 *   pagable persiste `late_confirmed` y conserva el resultado de negocio.
 *
 * Lock canónico `orders → payments`: el pedido se bloquea antes del pago.
 */
export async function applyBinanceQueryToPayment(
  db: PoolClient,
  input: {
    paymentId: string;
    query: BinanceQueryOrderResult;
    source: "webhook" | "poll";
    correlationId: string;
    rawConfirmation: unknown;
    clock?: { now(): Date };
    onMismatch?: PaymentMismatchSink;
  },
): Promise<ApplyBinanceQueryResult> {
  const ref = await db.query<{ order_id: string }>(
    `SELECT order_id FROM payments WHERE id = $1`,
    [input.paymentId],
  );
  if (!ref.rows[0]) throw new BusinessError(ORDER_NOT_FOUND);

  await db.query(`SELECT id FROM orders WHERE id = $1 FOR UPDATE`, [
    ref.rows[0].order_id,
  ]);

  const paymentRes = await db.query<{
    id: string;
    order_id: string;
    method_code: string;
    status: string;
    currency: string;
    amount_expected: string;
    provider_ref: string | null;
  }>(
    `SELECT id, order_id, method_code, status, currency,
            amount_expected::text AS amount_expected, provider_ref
     FROM payments
     WHERE id = $1
     FOR UPDATE`,
    [input.paymentId],
  );
  const payment = paymentRes.rows[0];
  if (!payment) throw new BusinessError(ORDER_NOT_FOUND);

  // Un pago ya confirmado no se reevalúa: la conciliación es manual (fuera de alcance).
  if (payment.status === "confirmed") {
    return {
      result: "MATCH",
      alreadyConfirmed: true,
      outcome: "confirmed",
      lateConfirmationId: null,
    };
  }
  if (payment.status === "late_confirmed") {
    const late = await db.query<{ id: string }>(
      `SELECT id::text AS id FROM payment_late_confirmations WHERE payment_id = $1`,
      [payment.id],
    );
    if (!late.rows[0]) throw new BusinessError(INTERNAL_ERROR);
    return {
      result: "MATCH",
      alreadyConfirmed: true,
      outcome: "late_confirmed",
      lateConfirmationId: late.rows[0].id,
    };
  }

  const classification = binanceQueryMatchesUsdExpectation({
    query: input.query,
    expectedUsdAmount: payment.amount_expected,
    expectedCurrency: payment.currency,
  });

  if (classification.result === "NOT_YET") return { result: "NOT_YET" };

  const now = (input.clock?.now() ?? new Date()).toISOString();

  if (classification.result === "MISMATCH") {
    const updated = await db.query<{ id: string }>(
      `UPDATE payments
       SET status = 'mismatch',
           failure_reason = $2,
           updated_at = $3::timestamptz
       WHERE id = $1 AND status IN ('created', 'pending')
       RETURNING id`,
      [payment.id, classification.reason, now],
    );
    // El pedido sigue `pending_payment`; solo se marca para revisión humana.
    await db.query(
      `UPDATE orders
       SET needs_attention = true, updated_at = $2::timestamptz
       WHERE id = $1`,
      [payment.order_id, now],
    );
    (input.onMismatch ?? consolePaymentMismatchSink)({
      paymentId: payment.id,
      orderId: payment.order_id,
      methodCode: payment.method_code,
      currency: payment.currency,
      expected: payment.amount_expected,
      receivedRaw: input.query.fiatAmount,
      reason: classification.reason,
      source: input.source,
      providerRef: payment.provider_ref,
      correlationId: input.correlationId,
    });
    return {
      result: "MISMATCH",
      reason: classification.reason,
      transitioned: (updated.rowCount ?? 0) > 0,
    };
  }

  const confirmed = await confirmPayment(db, {
    paymentId: payment.id,
    amountReceived: payment.amount_expected,
    rawConfirmation: input.rawConfirmation,
    clock: input.clock,
    source: input.source,
    correlationId: input.correlationId,
  });
  return {
    result: "MATCH",
    alreadyConfirmed: confirmed.alreadyConfirmed,
    outcome: confirmed.outcome,
    lateConfirmationId: confirmed.lateConfirmationId,
  };
}

import "server-only";
import type { Pool, PoolClient } from "pg";
import {
  ORDER_NOT_FOUND,
  ORDER_NOT_PAYABLE,
  START_PAYMENT_FAILED,
} from "../../../lib/errors/codes";
import { BusinessError } from "../../../lib/errors/problem";
import { type PaymentStatus, type PaymentView } from "./contract";
import { fixedQrViewFromSnapshot } from "./fixed-qr-view";
import type { CheckoutMethodCode } from "./method-matrix";
import { getOrderByAccessToken } from "./order-access";
import { computeEffectiveOrderStatus } from "./order-effective-status";
import { startPaymentInTx } from "../../payments/lib/start-payment";
import { normalizeExpectedAmount } from "../../payments/lib/payment-amount";

/**
 * Start/retry de pago con token de acceso (AC-SF-12, AC-SF-30).
 * Una TX: lock de la orden + `payments` (+ `qr_payload` para QR BOB).
 * Si ya hay un pago abierto se devuelve ese (idempotente, `uq_payments_one_open`).
 */

export type StartOrderPaymentInput = {
  token: string;
  methodCode: CheckoutMethodCode;
  correlationId: string;
};

export type StartOrderPaymentDeps = {
  pool: Pick<Pool, "connect" | "query">;
};

type OrderLockRow = {
  id: string;
  public_code: string;
  status: string;
  currency: "BOB" | "USD";
  total: string;
  price_audience: "client" | "reseller";
  fx_rate_to_bob: string;
  expires_at: Date | null;
  guest_email: string | null;
  user_id: string | null;
  needs_attention: boolean;
};

type PaymentRow = {
  id: string;
  method_code: CheckoutMethodCode;
  status: PaymentStatus;
  currency: "BOB" | "USD";
  amount_expected: string;
  amount_bob: string;
  expires_at: Date | null;
  qr_payload: string | null;
  checkout_url: string | null;
  raw_confirmation: unknown;
  note_code: string | null;
};

function toPaymentView(row: PaymentRow): PaymentView {
  const amountExpected = normalizeExpectedAmount(row.amount_expected);
  return {
    paymentId: row.id,
    methodCode: row.method_code,
    status: row.status,
    currency: row.currency,
    amountExpected,
    displayAmountExpected: amountExpected,
    displayCurrency: row.currency,
    amountBob: row.amount_bob,
    expiresAt: row.expires_at ? row.expires_at.toISOString() : null,
    displayPayload: row.qr_payload,
    checkoutUrl: row.checkout_url,
    fixedQr: fixedQrViewFromSnapshot(row.raw_confirmation),
    noteCode: row.note_code,
  };
}

async function loadLatestPayment(
  db: Pick<PoolClient, "query">,
  orderId: string,
): Promise<PaymentRow | null> {
  const result = await db.query<PaymentRow>(
    `SELECT id,
            method_code,
            status,
            currency,
            amount_expected::text AS amount_expected,
            amount_bob::text AS amount_bob,
            expires_at,
            qr_payload,
            checkout_url,
            raw_confirmation,
            note_code
     FROM payments
     WHERE order_id = $1
     ORDER BY created_at DESC, id DESC
     LIMIT 1`,
    [orderId],
  );
  return result.rows[0] ?? null;
}

export async function startOrderPayment(
  deps: StartOrderPaymentDeps,
  input: StartOrderPaymentInput,
): Promise<PaymentView> {
  if (!input.token || input.token.length > 256) {
    throw new BusinessError(ORDER_NOT_FOUND);
  }

  const client = await deps.pool.connect();
  try {
    await client.query("BEGIN");

    // Verifica el token (timing-safe) y resuelve la orden sin filtrar existencia.
    const access = await getOrderByAccessToken(client, input.token);
    const orderRes = await client.query<OrderLockRow>(
      `SELECT id,
              public_code,
              status,
              currency,
              total::text AS total,
              price_audience,
              fx_rate_to_bob::text AS fx_rate_to_bob,
              expires_at,
              guest_email,
              user_id,
              needs_attention
       FROM orders
       WHERE id = $1
       FOR UPDATE`,
      [access.orderId],
    );
    const order = orderRes.rows[0];
    if (!order) throw new BusinessError(ORDER_NOT_FOUND);
    const effectiveStatus = computeEffectiveOrderStatus({
      status: order.status,
      expiresAt: order.expires_at ? order.expires_at.toISOString() : null,
    });
    if (effectiveStatus !== "pending_payment") {
      throw new BusinessError(ORDER_NOT_PAYABLE);
    }

    const openPayment = await loadLatestPayment(client, order.id);
    // Anti doble cobro: un pedido en revisión (o con un pago `mismatch`) no
    // admite un pago nuevo — el proveedor puede haber cobrado ya.
    if (order.needs_attention || openPayment?.status === "mismatch") {
      throw new BusinessError(ORDER_NOT_PAYABLE);
    }
    if (
      openPayment &&
      (openPayment.status === "created" || openPayment.status === "pending")
    ) {
      await client.query("COMMIT");
      return toPaymentView(openPayment);
    }

    const expiresAt = order.expires_at ?? new Date();
    const started = await startPaymentInTx(client, {
      orderId: order.id,
      publicCode: order.public_code,
      amount: order.total,
      currency: order.currency,
      buyerType:
        order.user_id === null
          ? "guest"
          : order.price_audience === "reseller"
            ? "reseller"
            : "customer",
      userId: order.user_id,
      priceAudience: order.price_audience,
      fxRateToBob: order.fx_rate_to_bob,
      expiresAt: expiresAt.toISOString(),
      methodCode: input.methodCode,
      correlationId: input.correlationId,
    });

    if (!started.ok) {
      // El catch hace ROLLBACK: no queda un pago a medias; la orden sigue `pending_payment`.
      // `startPaymentInTx` ya traduce fallos desconocidos a START_PAYMENT_FAILED;
      // los códigos de negocio (p. ej. INSUFFICIENT_WALLET) llegan tal cual al cliente.
      throw new BusinessError(started.code);
    }

    const created = await loadLatestPayment(client, order.id);
    await client.query("COMMIT");
    if (!created) throw new BusinessError(START_PAYMENT_FAILED);
    return toPaymentView(created);
  } catch (error) {
    try {
      await client.query("ROLLBACK");
    } catch {
      /* el error original manda */
    }
    throw error;
  } finally {
    client.release();
  }
}

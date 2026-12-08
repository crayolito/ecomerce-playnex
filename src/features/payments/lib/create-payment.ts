import "server-only";
import type { PoolClient } from "pg";
import {
  AMOUNT_MISMATCH,
  ORDER_NOT_FOUND,
  ORDER_NOT_PAYABLE,
  PAYMENT_METHOD_DISABLED,
  START_PAYMENT_FAILED,
} from "../../../lib/errors/codes";
import { BusinessError } from "../../../lib/errors/problem";
import {
  assertPaymentMethodAllowed,
  type CheckoutMethodCode,
} from "../../checkout/lib/method-matrix";
import type { StoreCurrency } from "../../product-detail/lib/price-fx";
import { amountBobFromOrder, compareDecimals } from "./money";

export type CreatePaymentInput = {
  orderId: string;
  methodCode: CheckoutMethodCode;
  /** Monto citado por el caller (create-order); se compara con orders.total del servidor. */
  quotedAmount: string;
  quotedCurrency: StoreCurrency;
  userId: string | null;
  expiresAt: string;
  correlationId: string;
};

export type CreatePaymentResult = {
  paymentId: string;
  amountExpected: string;
  amountBob: string;
  currency: StoreCurrency;
  methodCode: CheckoutMethodCode;
  status: "created" | "pending";
  providerRef: string | null;
};

type OrderRow = {
  id: string;
  status: string;
  currency: StoreCurrency;
  total: string;
  fx_rate_to_bob: string;
  user_id: string | null;
  expires_at: string | null;
};

/**
 * Crea un pago abierto para un pedido pending_payment.
 * Fuente de verdad: orders.total / currency / fx_rate_to_bob (sin columnas inventadas).
 */
export async function createPayment(
  db: PoolClient,
  input: CreatePaymentInput,
): Promise<CreatePaymentResult> {
  const isGuest = input.userId === null;
  assertPaymentMethodAllowed({
    currency: input.quotedCurrency,
    methodCode: input.methodCode,
    isGuest,
  });

  const method = await db.query<{ is_enabled: boolean; currency: string }>(
    `SELECT is_enabled, currency
     FROM payment_methods
     WHERE code = $1`,
    [input.methodCode],
  );
  const methodRow = method.rows[0];
  if (!methodRow || !methodRow.is_enabled) {
    throw new BusinessError(PAYMENT_METHOD_DISABLED);
  }

  const orderRes = await db.query<OrderRow>(
    `SELECT id,
            status,
            currency,
            total::text AS total,
            fx_rate_to_bob::text AS fx_rate_to_bob,
            user_id,
            expires_at
     FROM orders
     WHERE id = $1
     FOR UPDATE`,
    [input.orderId],
  );
  const order = orderRes.rows[0];
  if (!order) throw new BusinessError(ORDER_NOT_FOUND);
  if (order.status !== "pending_payment") {
    throw new BusinessError(ORDER_NOT_PAYABLE);
  }
  if (order.currency !== input.quotedCurrency) {
    throw new BusinessError(AMOUNT_MISMATCH);
  }
  if (compareDecimals(order.total, input.quotedAmount) !== 0) {
    throw new BusinessError(AMOUNT_MISMATCH);
  }

  const amountBob = amountBobFromOrder({
    currency: order.currency,
    total: order.total,
    fxRateToBob: order.fx_rate_to_bob,
  });

  const rateToBob =
    order.currency === "BOB" ? null : order.fx_rate_to_bob;

  try {
    const inserted = await db.query<{
      id: string;
      status: "created" | "pending";
    }>(
      `INSERT INTO payments (
         order_id, method_code, status, currency,
         amount_expected, amount_bob, rate_to_bob, expires_at
       ) VALUES (
         $1, $2, 'pending', $3,
         $4::numeric, $5::numeric, $6::numeric, $7::timestamptz
       )
       RETURNING id, status`,
      [
        order.id,
        input.methodCode,
        order.currency,
        order.total,
        amountBob,
        rateToBob,
        input.expiresAt,
      ],
    );
    const row = inserted.rows[0];
    return {
      paymentId: row.id,
      amountExpected: order.total,
      amountBob,
      currency: order.currency,
      methodCode: input.methodCode,
      status: row.status,
      providerRef: null,
    };
  } catch (err) {
    const code =
      typeof err === "object" && err !== null && "code" in err
        ? String((err as { code: unknown }).code)
        : "";
    // uq_payments_one_open / uq_payments_one_confirmed
    if (code === "23505") throw new BusinessError(ORDER_NOT_PAYABLE);
    throw new BusinessError(START_PAYMENT_FAILED);
  }
}

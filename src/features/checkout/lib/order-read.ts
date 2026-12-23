import "server-only";
import {
  INTERNAL_ERROR,
} from "../../../lib/errors/codes";
import { BusinessError } from "../../../lib/errors/problem";
import type { StoreCurrency } from "../../../lib/currency/store-currency";
import type {
  OrderDeliveryViewDTO,
  OrderDeliveryViewPort,
} from "../../entrega/ports/order-delivery-view-port";
import type { Queryable } from "../../product-detail/lib/price-fx";
import type { OrderStateView, PaymentStatus, PaymentView } from "./contract";
import { fixedQrViewFromSnapshot } from "./fixed-qr-view";
import { getOrderByAccessToken } from "./order-access";
import { computeEffectiveOrderStatus } from "./order-effective-status";
import { normalizeExpectedAmount } from "../../payments/lib/payment-amount";
import { resolveOrderDisplayMoney } from "../../../lib/currency/order-display";

/**
 * Lectura de pedido por token (AC-SF-15/17). El token resuelve la orden acá y los
 * ítems los arma Entrega por su puerto: Storefront no consulta `order_items`.
 */

const PAYMENT_STATUSES = [
  "created",
  "pending",
  "confirmed",
  "late_confirmed",
  "failed",
  "expired",
  "mismatch",
] as const satisfies readonly PaymentStatus[];

/**
 * Allowlist del pago (design §4.4): nada de `failure_reason`, `rate_to_bob` ni
 * `amount_received`. `raw_confirmation` se lee solo para derivar `fixedQr`
 * (campos seguros) y jamás se devuelve crudo. Los montos salen con 2 decimales
 * porque es dato de display; el formato lo hace `money.ts`.
 */
const PAYMENT_ALLOWLIST = `id,
       method_code,
       status,
       currency,
       amount_expected::numeric::text AS amount_expected,
       amount_bob::numeric(14,2)::text AS amount_bob,
       expires_at,
       qr_payload,
       checkout_url,
       raw_confirmation,
       note_code`;

type PaymentRow = {
  id: string;
  method_code: string;
  status: string;
  currency: string;
  amount_expected: string;
  amount_bob: string;
  expires_at: Date | null;
  qr_payload: string | null;
  checkout_url: string | null;
  raw_confirmation: unknown;
  note_code: string | null;
};

function asPaymentStatus(value: string): PaymentStatus {
  const found = PAYMENT_STATUSES.find((status) => status === value);
  // El CHECK de `payments` garantiza el enum: un valor raro es corrupción, no un default.
  if (!found) throw new BusinessError(INTERNAL_ERROR);
  return found;
}

function asStoreCurrency(value: string): StoreCurrency {
  if (value === "BOB" || value === "USD") return value;
  throw new BusinessError(INTERNAL_ERROR);
}

export type PaymentDisplayContext = {
  fxRateToBob: string | null;
  viewCurrency: StoreCurrency;
};

function toPaymentView(
  row: PaymentRow,
  display?: PaymentDisplayContext,
): PaymentView {
  const currency = asStoreCurrency(row.currency);
  const amountExpected = normalizeExpectedAmount(row.amount_expected);
  const view = resolveOrderDisplayMoney({
    amount: amountExpected,
    orderCurrency: currency,
    fxRateToBob: display?.fxRateToBob ?? null,
    viewCurrency: display?.viewCurrency ?? currency,
  });
  return {
    paymentId: row.id,
    methodCode: row.method_code as PaymentView["methodCode"],
    status: asPaymentStatus(row.status),
    currency,
    amountExpected,
    displayAmountExpected: view.amount,
    displayCurrency: view.currency,
    amountBob: row.amount_bob,
    expiresAt: row.expires_at ? row.expires_at.toISOString() : null,
    displayPayload: row.qr_payload,
    checkoutUrl: row.checkout_url,
    fixedQr: fixedQrViewFromSnapshot(row.raw_confirmation),
    noteCode: row.note_code,
  };
}

/** Último pago del pedido (`created_at DESC`); `null` si todavía no hay ninguno. */
export async function readLastPayment(
  db: Queryable,
  orderId: string,
  display?: PaymentDisplayContext,
): Promise<PaymentView | null> {
  const result = await db.query<PaymentRow>(
    `SELECT ${PAYMENT_ALLOWLIST}
     FROM payments
     WHERE order_id = $1
     ORDER BY created_at DESC, id DESC
     LIMIT 1`,
    [orderId],
  );
  const row = result.rows[0];
  return row ? toPaymentView(row, display) : null;
}

export type ReadOrderStateInput = {
  db: Queryable;
  /** Puerto real de Entrega (enmienda 5): el dueño del query y del DTO de ítems. */
  delivery: Pick<OrderDeliveryViewPort, "getOrderDeliveryView">;
  token: string;
  /** Preferencia de visualización del cliente; por defecto, la moneda real del pedido. */
  viewCurrency?: StoreCurrency;
};

/**
 * Resuelve el token contra `orders`. La autorización es el hash: no hay otra puerta.
 * Devuelve también el `orderId` porque el pago y los ítems se leen por id.
 */
export async function readOrderHeader(
  db: Queryable,
  token: string,
  viewCurrency?: StoreCurrency,
): Promise<{
  orderId: string;
  order: OrderStateView["order"];
  fxRateToBob: string | null;
}> {
  const order = await getOrderByAccessToken(db, token);
  const currency = asStoreCurrency(order.currency);
  const display = resolveOrderDisplayMoney({
    amount: order.total,
    orderCurrency: currency,
    fxRateToBob: order.fxRateToBob,
    viewCurrency: viewCurrency ?? currency,
  });
  return {
    orderId: order.orderId,
    fxRateToBob: order.fxRateToBob,
    order: {
      publicCode: order.publicCode,
      status: computeEffectiveOrderStatus({
        status: order.status,
        expiresAt: order.expiresAt,
      }),
      currency,
      total: order.total,
      displayTotal: display.amount,
      displayCurrency: display.currency,
      expiresAt: order.expiresAt,
      updatedAt: order.updatedAt,
    },
  };
}

/**
 * Orquestación de `GET /api/orders/[token]` (design §4.4): token → orden + último
 * pago + ítems de Entrega. Sin `orderId`, `guestEmail`, `userId` ni hash en la salida.
 */
export async function readOrderState(
  input: ReadOrderStateInput,
): Promise<OrderStateView> {
  const { orderId, order, fxRateToBob } = await readOrderHeader(
    input.db,
    input.token,
    input.viewCurrency,
  );
  const [payment, delivery] = await Promise.all([
    readLastPayment(input.db, orderId, {
      fxRateToBob,
      viewCurrency: order.displayCurrency,
    }),
    // El token ya autorizó arriba: el puerto recibe el `orderId` resuelto.
    input.delivery.getOrderDeliveryView({ orderId }),
  ]);
  return { order, payment, items: delivery.items };
}

/**
 * Variante para el RSC: cuando la página ya leyó el DTO de Entrega para pintar la
 * sección de entrega, no se consultan los ítems dos veces.
 */
export async function readOrderStateWithDelivery(input: {
  db: Queryable;
  token: string;
  deliveryItems: OrderDeliveryViewDTO["items"];
  viewCurrency?: StoreCurrency;
}): Promise<OrderStateView> {
  const { orderId, order, fxRateToBob } = await readOrderHeader(
    input.db,
    input.token,
    input.viewCurrency,
  );
  const payment = await readLastPayment(input.db, orderId, {
    fxRateToBob,
    viewCurrency: order.displayCurrency,
  });
  return { order, payment, items: input.deliveryItems };
}

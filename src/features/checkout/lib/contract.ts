import { z } from "zod";
import type { StoreCurrency } from "../../../lib/currency/store-currency";
import type { CreateOrderResult } from "./create-order";
import type { OrderDeliveryItemDTO } from "../../entrega/application/get-order-delivery-view";

/**
 * Contrato único del borde de pedidos (AC-SF-24/AC-SF-29). Lo consumen los Route
 * Handlers y los hooks de UI: un solo shape, no dos mocks.
 *
 * Los objetos de request van SIN `.strict()`: un campo desconocido (`total`,
 * `role`, `clientQuotedTotal`) se descarta y el request sigue (spec enmienda 4).
 */

const CONTROL_CHARS_RE = /[\u0000-\u001f\u007f]/;

export const INPUT_DATA_MAX_KEYS = 10;
export const INPUT_DATA_MAX_KEY_LENGTH = 40;
export const INPUT_DATA_MAX_VALUE_LENGTH = 500;
export const INPUT_DATA_MAX_SERIALIZED_BYTES = 4096;

function utf8Bytes(value: string): number {
  return new TextEncoder().encode(value).length;
}

/**
 * `inputData` no secreto y acotado (AC-SF-29): nunca viaja a logs ni al DTO y su
 * única persistencia es `order_items.input_data`.
 */
export const inputDataSchema = z
  .record(
    z.string().min(1).max(INPUT_DATA_MAX_KEY_LENGTH),
    z.string().max(INPUT_DATA_MAX_VALUE_LENGTH),
  )
  .refine((record) => Object.keys(record).length <= INPUT_DATA_MAX_KEYS, {
    message: `Máximo ${INPUT_DATA_MAX_KEYS} campos`,
  })
  .refine(
    (record) =>
      Object.values(record).every(
        (value) => !/[<>]/.test(value) && !CONTROL_CHARS_RE.test(value),
      ),
    { message: "Los valores no admiten etiquetas ni caracteres de control" },
  )
  .refine(
    (record) =>
      utf8Bytes(JSON.stringify(record)) <= INPUT_DATA_MAX_SERIALIZED_BYTES,
    { message: "Los datos del producto son demasiado extensos" },
  );

export const MAX_CART_LINES = 20;
export const MAX_QTY_PER_LINE = 10;

export const cartLineSchema = z.object({
  variantId: z.uuid(),
  quantity: z.number().int().min(1).max(MAX_QTY_PER_LINE),
  inputData: inputDataSchema.optional(),
});

export const quoteRequestSchema = z.object({
  lines: z.array(cartLineSchema).min(1).max(MAX_CART_LINES),
  currency: z.enum(["BOB", "USD"]),
});

export const METHOD_CODES = ["qr_bob", "wallet", "binance_pay"] as const;
export const methodCodeSchema = z.enum(METHOD_CODES);

export const createOrderRequestSchema = quoteRequestSchema.extend({
  methodCode: methodCodeSchema,
  // Obligatorio para invitado (se exige en el borde según la sesión, AC-SF-32).
  guestEmail: z.email().max(254).optional(),
  captchaToken: z.string().max(2048).optional(),
});

export const recoverRequestSchema = z.object({
  email: z.email().max(254),
  captchaToken: z.string().max(2048).optional(),
});

export const claimRequestSchema = z.object({
  guestEmail: z.email().max(254).optional(),
});

export const paymentRequestSchema = z.object({
  methodCode: methodCodeSchema,
});

export type QuoteUnavailableCode =
  | "VARIANT_UNAVAILABLE"
  | "VARIANT_PRICE_INCOMPLETE"
  | "PRICE_CURRENCY_INVALID";

export type QuoteLineResult =
  | {
      variantId: string;
      status: "priced";
      unitPrice: string;
      lineTotal: string;
    }
  | {
      variantId: string;
      status: "unavailable";
      code: QuoteUnavailableCode;
    };

export type QuoteResult = {
  currency: StoreCurrency;
  subtotal: string;
  total: string;
  /** Tasa usada al cotizar; `null` si no hubo conversión (D4 variante C). */
  fxRateToBob: string | null;
  lines: QuoteLineResult[];
};

export type PaymentStatus =
  | "created"
  | "pending"
  | "confirmed"
  | "late_confirmed"
  | "failed"
  | "expired"
  | "mismatch";

/**
 * QR fijo estático de un pago en modo `fixed_qr` (U7): solo estos campos
 * seguros salen del snapshot; `raw_confirmation` nunca se expone crudo.
 */
export type FixedQrView = {
  version: number;
  publicId: string;
  format: string;
  sha256: string;
  src: string;
};

export type PaymentView = {
  paymentId: string;
  methodCode: (typeof METHOD_CODES)[number];
  status: PaymentStatus;
  currency: StoreCurrency;
  amountExpected: string;
  /** Equivalente para la vista del cliente (Bs si vista BOB y pedido USD); nunca es monto de cobro. */
  displayAmountExpected: string;
  displayCurrency: StoreCurrency;
  amountBob: string;
  expiresAt: string | null;
  displayPayload: string | null;
  checkoutUrl: string | null;
  /** Derivado del snapshot `fixed_qr`; `null` para `qr_bob`, `wallet` o sin QR. */
  fixedQr: FixedQrView | null;
  /** Código de 5 caracteres para la nota Binance SAPI; `null` fuera de Binance SAPI. */
  noteCode: string | null;
};

export type OrderSummaryView = {
  publicCode: string;
  status: string;
  currency: StoreCurrency;
  total: string;
  /** Total de vista para el cliente (Bs con la tasa congelada si vista BOB y pedido USD). */
  displayTotal: string;
  displayCurrency: StoreCurrency;
  expiresAt: string | null;
  updatedAt: string;
};

export type OrderStateView = {
  order: OrderSummaryView;
  payment: PaymentView | null;
  items: OrderDeliveryItemDTO[];
};

/** Resultado de la verificación Binance SAPI (S8), compartido borde ↔ UI. */
export const BINANCE_SYNC_RESULT_VALUES = [
  "synced",
  "throttled",
  "unconfigured",
  "error",
] as const;

export const binanceSyncSummarySchema = z.strictObject({
  result: z.enum(BINANCE_SYNC_RESULT_VALUES),
  manual: z.boolean(),
});

export type BinanceSyncResultValue =
  (typeof BINANCE_SYNC_RESULT_VALUES)[number];

export type BinanceSyncSummary = {
  result: BinanceSyncResultValue;
  manual: boolean;
};

export type BinanceSyncState = OrderStateView & {
  binanceSync: BinanceSyncSummary;
};

export type CreateOrderResponse = CreateOrderResult;

/**
 * El email es obligatorio solo para invitado: el schema no conoce la sesión, así que
 * el borde lo exige acá devolviendo un error inline (AC-SF-32).
 */
export function guestEmailFieldError(
  input: { guestEmail?: string },
  isGuest: boolean,
): string | null {
  if (!isGuest) return null;
  return input.guestEmail ? null : "Ingresa un correo para comprar como invitado";
}

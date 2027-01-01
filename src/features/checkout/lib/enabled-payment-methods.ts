import "server-only";
import type { Pool } from "pg";
import type { PaymentMethodItem } from "../../../../data/home-editable.types";
import type {
  CheckoutPaymentMethod,
  CheckoutPaymentMethodIcon,
} from "../../../../data/checkout-pago.types";
import { toMethodUiId } from "../../cart-view/lib/method-id-map";
import { methodsOfCurrency } from "./method-matrix";
import { newCorrelationId } from "../../../lib/errors/correlation";
import { describeError, logEvent } from "../../../lib/log/app-log";
import type { StoreCurrency } from "../../../lib/currency/store-currency";

/** Los pedidos nuevos se cobran siempre en USD; la moneda de vista es solo display. */
const CHECKOUT_ORDER_CURRENCY: StoreCurrency = "USD";

/**
 * Fuente única de los métodos de pago visibles en Home y checkout: filas
 * habilitadas de `payment_methods`, en el orden definido por el Admin.
 */
export type EnabledPaymentMethodRow = {
  code: string;
  displayName: string;
  currency: string;
  position: number;
};

type Queryable = Pick<Pool, "query">;

const KNOWN_CODES = new Set(["binance_pay", "qr_bob", "wallet"]);
/** `qr_bob` está oculto para el comprador (home/footer/carrito/checkout); solo admin lo ve. */
const BUYER_HIDDEN_CODES = new Set(["qr_bob"]);

const CHECKOUT_DESCRIPTIONS: Record<string, string> = {
  binance_pay: "Pagar con saldo de Binance.",
  qr_bob: "Pagar con un código QR desde tu banco.",
  wallet: "Pagar con el saldo de tu billetera.",
};

const CHECKOUT_ICONS: Record<string, CheckoutPaymentMethodIcon> = {
  binance_pay: { kind: "stroke", name: "binance" },
  qr_bob: { kind: "stroke", name: "qr" },
  wallet: { kind: "stroke", name: "wallet" },
};

export async function loadEnabledPaymentMethodRows(
  db: Queryable,
): Promise<EnabledPaymentMethodRow[]> {
  const result = await db.query<{
    code: string;
    display_name: string;
    currency: string;
    position: number;
  }>(
    `SELECT code, display_name, currency, position
     FROM payment_methods
     WHERE is_enabled = true
     ORDER BY position ASC, code ASC`,
  );
  return result.rows.map((row) => ({
    code: row.code,
    displayName: row.display_name,
    currency: row.currency,
    position: row.position,
  }));
}

function safeLogMessage(error: unknown): string {
  return describeError(error).replace(/<[^>]*>/g, " ").replace(/[<>]/g, "");
}

export async function loadEnabledPaymentRowsSafe(
  db: Queryable,
  event: string,
  logger: typeof logEvent = logEvent,
): Promise<EnabledPaymentMethodRow[]> {
  try {
    return await loadEnabledPaymentMethodRows(db);
  } catch (error) {
    logger("error", event, {
      correlationId: newCorrelationId(),
      message: safeLogMessage(error),
    });
    return [];
  }
}

/**
 * Métodos del paso `/checkout/pago` para los rieles del pedido nuevo (USD).
 * La moneda efectiva del cliente (BOB/USD) es solo vista y no filtra rieles:
 * un cliente en vista BOB debe ver `binance_pay`/`wallet`, nunca `qr_bob`.
 */
export function toCheckoutPaymentMethods(
  rows: readonly EnabledPaymentMethodRow[],
): CheckoutPaymentMethod[] {
  const allowed = new Set<string>(methodsOfCurrency(CHECKOUT_ORDER_CURRENCY));
  return rows
    .filter(
      (row) =>
        KNOWN_CODES.has(row.code) &&
        !BUYER_HIDDEN_CODES.has(row.code) &&
        allowed.has(row.code),
    )
    .map((row) => {
      const code = row.code as "binance_pay" | "qr_bob" | "wallet";
      return {
        id: toMethodUiId(code),
        name: row.displayName,
        description: CHECKOUT_DESCRIPTIONS[code],
        icon: CHECKOUT_ICONS[code],
        currencies: [CHECKOUT_ORDER_CURRENCY],
        navigatesToQr: code === "qr_bob",
      };
    });
}

/** Tira del Home: solo métodos reales habilitados, sin logos placeholder. */
export function toHomePaymentMethodItems(
  rows: readonly EnabledPaymentMethodRow[],
): PaymentMethodItem[] {
  return rows
    .filter((row) => KNOWN_CODES.has(row.code) && !BUYER_HIDDEN_CODES.has(row.code))
    .map((row) => ({
      id: row.code,
      name: row.displayName,
      imageSrc: "",
      imageAlt: row.displayName,
      imageWidth: 0,
      imageHeight: 0,
    }));
}

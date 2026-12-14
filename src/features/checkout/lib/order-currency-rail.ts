/**
 * AC-MR-22 (specs/moneda-region, "Enmiendas post-apply — INTEGRACIÓN 6"): lectura
 * fail-closed del riel de la moneda del pedido.
 *
 * Si la moneda solicitada no tiene ningún riel habilitado (`payment_methods.is_enabled
 * = true` para su matriz, `method-matrix.ts`), `createOrder` rechaza antes del INSERT
 * con `PAYMENT_METHOD_DISABLED` (HTTP 422, código existente — sin códigos nuevos).
 * No cae a `qr_bob`, no simula método pagable y cero filas escritas.
 *
 * La lectura vive aquí para que `create-order.ts` solo orqueste; el assert es puro
 * para que el mutate set de Stryker lo cubra igual que `fx-freeze.ts` y
 * `method-matrix.ts`.
 */
import type { Pool } from "pg";
import { PAYMENT_METHOD_DISABLED } from "../../../lib/errors/codes";
import { BusinessError } from "../../../lib/errors/problem";
import type { StoreCurrency } from "../../product-detail/lib/price-fx";
import {
  methodsOfCurrency,
  type CheckoutMethodCode,
} from "./method-matrix";

export type CurrencyRailDb = Pick<Pool, "query">;

/** Stub de solo-lectura para tests sin PG: el runtime nunca pasa filas crudas. */
export type CurrencyRailQueryStub = {
  query: (
    text: string,
    params?: unknown[],
  ) => Promise<{
    rows: Array<{ code: string; is_enabled: boolean }>;
    rowCount: number | null;
  }>;
};

export type CurrencyRail = {
  BOB: boolean;
  USD: boolean;
};

/** Matrices completas de `method-matrix.ts` (fuente única), orden estable. */
export const CHECKOUT_METHODS: readonly CheckoutMethodCode[] = [
  "qr_bob",
  "wallet",
  "binance_pay",
];

export async function loadOrderCurrencyRail(
  db: CurrencyRailDb | CurrencyRailQueryStub,
): Promise<CurrencyRail> {
  const result = await db.query(
    `SELECT code, is_enabled FROM payment_methods
     WHERE code = ANY($1::text[])`,
    [[...CHECKOUT_METHODS]],
  );
  const enabled = new Set(
    result.rows
      .filter((row) => row.is_enabled === true)
      .map((row) => row.code as CheckoutMethodCode),
  );
  return {
    BOB: methodsOfCurrency("BOB").some((code) => enabled.has(code)),
    // Matriz USD de un elemento: some ≡ every (mutante equivalente, ver
    // tests/checkout/create-order-pure.unit.test.ts). El aserto del unit test
    // ancla la semántica "al menos uno" de D10.
    // Stryker disable next-line MethodExpression
    USD: methodsOfCurrency("USD").some((code) => enabled.has(code)),
  };
}

export function assertOrderCurrencyRailEnabled(input: {
  currency: StoreCurrency;
  rail: CurrencyRail;
}): void {
  if (!input.rail[input.currency]) {
    throw new BusinessError(PAYMENT_METHOD_DISABLED);
  }
}

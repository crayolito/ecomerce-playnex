import { bobEquivalentFromUsd } from "./bob-equivalent";
import type { StoreCurrency } from "./store-currency";

export type OrderDisplayMoney = {
  amount: string;
  currency: StoreCurrency;
};

/**
 * Vista del dinero de un pedido para el cliente (S3):
 * - Pedido USD + vista BOB ⇒ equivalente Bs con `fx_rate_to_bob` congelado.
 * - Pedido histórico BOB ⇒ se conserva en BOB (nunca se recalcula en otra moneda).
 * - Resto ⇒ moneda real del pedido.
 * Si falta una tasa válida, no se inventa una cifra: se conserva USD.
 */
export function resolveOrderDisplayMoney(input: {
  amount: string;
  orderCurrency: StoreCurrency;
  fxRateToBob: string | null;
  viewCurrency: StoreCurrency;
}): OrderDisplayMoney {
  if (
    input.orderCurrency === "USD" &&
    input.viewCurrency === "BOB" &&
    input.fxRateToBob !== null
  ) {
    try {
      return {
        amount: bobEquivalentFromUsd(input.amount, input.fxRateToBob),
        currency: "BOB",
      };
    } catch {
      return { amount: input.amount, currency: input.orderCurrency };
    }
  }
  return { amount: input.amount, currency: input.orderCurrency };
}

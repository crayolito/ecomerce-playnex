import type { QuoteLineResult } from "../../checkout/lib/contract";
import type { CartState, CreateOrderLineInput } from "./cart-state";

/** One unit per variant: the unit price does not depend on quantity, so changing it needs no requote. */
export function cartQuoteLines(state: CartState): CreateOrderLineInput[] {
  return [...new Set(state.lines.map((line) => line.variantId))].map((variantId) => ({
    variantId,
    quantity: 1,
    inputData: {},
  }));
}

/**
 * Display copy of the cart with the prices the server resolved for this buyer.
 * The stored snapshot may belong to another role, region or currency.
 */
export function withQuotedPrices(state: CartState, quoted: readonly QuoteLineResult[]): CartState {
  const prices = new Map<string, string>();
  for (const line of quoted) {
    if (line.status === "priced") prices.set(line.variantId, line.unitPrice);
  }
  return {
    ...state,
    lines: state.lines.map((line) => {
      const unitPriceAmount = prices.get(line.variantId);
      return unitPriceAmount === undefined ? line : { ...line, display: { ...line.display, unitPriceAmount } };
    }),
  };
}

/** Keeps already quoted prices while a requote for a changed cart is in flight. */
export function mergeQuotedPrices(
  known: readonly QuoteLineResult[],
  fresh: readonly QuoteLineResult[],
): QuoteLineResult[] {
  const ids = new Set(fresh.map((line) => line.variantId));
  return [...known.filter((line) => !ids.has(line.variantId)), ...fresh];
}

import "server-only";
import {
  centsToAmount,
  multiplyAmountByQuantity,
} from "../../../lib/currency/money";
import { multiplyDecimal } from "../../product-detail/lib/price-decimal";
import type { StoreCurrency } from "../../product-detail/lib/price-fx";

/** 20 min en ms (literal; evita aritmética equivalente bajo mutación). */
export const ORDER_PENDING_TTL_MS = 1_200_000;

export type CostSnapshotInput = {
  priceMode: "manual" | "derived";
  costAmount: string | null;
  costCurrency: StoreCurrency | null;
  fxRateToBob: string;
  orderCurrency: StoreCurrency;
};

export type CostSnapshot = {
  costAmount: string | null;
  costCurrency: StoreCurrency | null;
  costFxRate: string | null;
  costBob: string | null;
};

export function costSnapshot(input: CostSnapshotInput): CostSnapshot {
  if (input.costAmount === null || input.costCurrency === null) {
    return {
      costAmount: null,
      costCurrency: null,
      costFxRate: null,
      costBob: null,
    };
  }
  if (input.priceMode === "derived") {
    const costBob =
      input.costCurrency === "BOB"
        ? input.costAmount
        : multiplyDecimal(input.costAmount, input.fxRateToBob);
    return {
      costAmount: input.costAmount,
      costCurrency: input.costCurrency,
      costFxRate: input.fxRateToBob,
      costBob,
    };
  }
  // MANUAL: costo si está; cost_fx_rate NULL; cost_bob si conocido.
  const costBob =
    input.costCurrency === "BOB"
      ? input.costAmount
      : multiplyDecimal(input.costAmount, input.fxRateToBob);
  return {
    costAmount: input.costAmount,
    costCurrency: input.costCurrency,
    costFxRate: null,
    costBob,
  };
}

export function lineCentsFor(unitAmount: string, quantity: number): number {
  return multiplyAmountByQuantity(unitAmount, quantity);
}

export function addLineToSubtotal(
  subtotalCents: number,
  unitAmount: string,
  quantity: number,
): { lineCents: number; nextSubtotalCents: number; lineTotal: string } {
  const lineCents = lineCentsFor(unitAmount, quantity);
  return {
    lineCents,
    nextSubtotalCents: subtotalCents + lineCents,
    lineTotal: centsToAmount(lineCents),
  };
}

export function totalFromSubtotalCents(subtotalCents: number): string {
  return centsToAmount(subtotalCents);
}

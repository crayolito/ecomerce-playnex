import "server-only";
import {
  centsToAmount,
  multiplyAmountByQuantity,
} from "../../../lib/currency/money";
import { divideDecimalCeil, multiplyDecimal } from "../../product-detail/lib/price-decimal";
import type { StoreCurrency } from "../../product-detail/lib/price-fx";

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

/**
 * Descuento por audiencia (AC-PRECIOS-5): `pct` llega de `store_settings.reseller_discount_pct`
 * (numeric(5,2)). Se aplica con aritmética decimal exacta y se redondea HACIA ARRIBA al centavo
 * para no regalar fracciones; el resultado sigue siendo un monto "dd.dd" comparable en centavos.
 */
export function applyDiscountPct(amount: string, pct: string): string {
  const match = /^(\d+)(?:\.(\d{1,2}))?$/.exec(pct);
  if (!match) throw new Error("applyDiscountPct: porcentaje inválido");
  const basisPoints = Number(match[1]) * 100 + Number((match[2] ?? "").padEnd(2, "0"));
  // Stryker disable next-line ConditionalExpression: `basisPoints < 0` es equivalente — el regex solo admite dígitos, así que basisPoints nunca es negativo (guarda defensiva inalcanzable).
  if (basisPoints < 0 || basisPoints >= 10_000) throw new Error("applyDiscountPct: porcentaje fuera de rango");
  if (basisPoints === 0) return amount;
  // factor = (10000 - bps) / 10000, expresado como decimal de 4 cifras (sin flotantes).
  const factor = `${10_000 - basisPoints}`.padStart(5, "0");
  const factorDecimal = `${factor.slice(0, 1)}.${factor.slice(1)}`;
  return divideDecimalCeil(multiplyDecimal(amount, factorDecimal), "1", 2);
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

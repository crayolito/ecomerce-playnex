import "server-only";

export type StockPlanLine = {
  variantId: string;
  quantity: number;
  fulfillmentType: string;
};

export type StockReservePlanItem = {
  variantId: string;
  quantity: number;
};

/** Solo own_stock entra al plan de reserva SKIP LOCKED. */
export function planOwnStockReservations(
  lines: readonly StockPlanLine[],
): StockReservePlanItem[] {
  const plan: StockReservePlanItem[] = [];
  for (const line of lines) {
    if (line.fulfillmentType === "own_stock") {
      plan.push({ variantId: line.variantId, quantity: line.quantity });
    }
  }
  return plan;
}

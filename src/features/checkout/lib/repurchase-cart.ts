import { addLine, emptyCart, type CartState } from "../../cart-view/lib/cart-state";
import type { RepurchaseLine } from "./repurchase-contract";

export function addRepurchaseLines(
  state: CartState,
  lines: readonly RepurchaseLine[],
  now: Date = new Date(),
): { state: CartState; addedCount: number } {
  let next = state;
  let addedCount = 0;
  for (const line of lines) {
    const candidate = addLine(
      next,
      {
        variantId: line.variantId,
        quantity: line.quantity,
        inputData: { ...line.inputData },
        display: { ...line.display },
      },
      now,
    );
    if (candidate !== next) {
      addedCount += 1;
      next = candidate;
    }
  }
  return { state: next, addedCount };
}

export function repurchaseNavigationTarget(addedCount: number): "/carrito" | null {
  return addedCount > 0 ? "/carrito" : null;
}

export { emptyCart };

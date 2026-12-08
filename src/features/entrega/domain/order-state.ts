import type {
  ItemStatus,
  OrderStateTransition,
  OrderStatus,
} from "./types";

/** Estados en los que Entrega puede tocar el pedido (AC-E1/AC-E12). */
const OPEN_ORDER: ReadonlySet<OrderStatus> = new Set(["paid", "fulfilling"]);
const TERMINAL_ITEM: ReadonlySet<ItemStatus> = new Set(["delivered", "cancelled"]);

/**
 * Máquina de estados del pedido (design §5.2):
 * - `failed` ⇒ fulfilling + atención (monótona).
 * - todos `delivered|cancelled` y ≥1 `delivered` ⇒ completed + completed_at.
 * - todos `cancelled` ⇒ noop (lo cerró Antifraude/Pagos).
 * - resto ⇒ fulfilling.
 */
export function nextOrderState(
  current: OrderStatus,
  items: ReadonlyArray<{ status: ItemStatus }>,
): OrderStateTransition {
  if (!OPEN_ORDER.has(current)) return { kind: "noop" };

  if (items.some((item) => item.status === "failed")) {
    return {
      kind: "transition",
      status: "fulfilling",
      setCompletedAt: false,
      raiseAttention: true,
    };
  }

  const allTerminal = items.length > 0 && items.every((item) => TERMINAL_ITEM.has(item.status));
  if (allTerminal) {
    const anyDelivered = items.some((item) => item.status === "delivered");
    if (!anyDelivered) return { kind: "noop" };
    return {
      kind: "transition",
      status: "completed",
      setCompletedAt: true,
      raiseAttention: false,
    };
  }

  return {
    kind: "transition",
    status: "fulfilling",
    setCompletedAt: false,
    raiseAttention: false,
  };
}

import type { OrderStateView } from "./contract";
import {
  clearPendingOrderIfToken,
  type PendingOrderPointer,
  type StorageLike,
} from "./pending-order-storage";

export type PendingOrderCheck = "pending" | "gone" | "unknown";

/**
 * Confirma contra el servidor si el pedido apuntado sigue `pending_payment`
 * (AC-R4-3/4). Error de red/5xx/429 conserva el puntero pero no confirma.
 */
export async function checkPendingOrder(
  pointer: PendingOrderPointer,
  fetchImpl: typeof fetch,
  storage?: StorageLike | null,
): Promise<PendingOrderCheck> {
  try {
    const response = await fetchImpl(
      `/api/orders/${encodeURIComponent(pointer.token)}`,
      { cache: "no-store", headers: { accept: "application/json" } },
    );
    if (response.status === 404) {
      clearPendingOrderIfToken(pointer.token, storage);
      return "gone";
    }
    if (!response.ok) return "unknown";
    const payload = (await response.json()) as { data?: OrderStateView };
    const status = payload.data?.order.status;
    if (typeof status !== "string") return "unknown";
    if (status === "pending_payment") return "pending";
    clearPendingOrderIfToken(pointer.token, storage);
    return "gone";
  } catch {
    return "unknown";
  }
}

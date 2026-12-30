import type {
  NormalizedProviderOrder,
  NormalizedProviderOrderItem,
} from "./provider-shape";

export type ProviderIntentRef = {
  externalPriceId: string | null;
};

const KNOWN_FAILURE_CODES = new Set([
  "price_changed",
  "out_of_stock",
  "insufficient_stock",
  "insufficient_balance",
  "invalid_player",
  "not_eligible",
  "quantity_not_supported",
  "provider_unavailable",
  "provider_rejected",
  "cancelled",
  "refunded",
  "unknown",
  "wrong_region",
  "player_not_found",
  "invalid_format",
  "mailbox_full",
  "maintenance_mode",
  "idempotency_key_reused",
  "terms_not_accepted",
  "ip_not_allowed",
  "insufficient_scope",
]);

/** Código estable y corto derivado del rechazo del proveedor (nunca texto libre). */
export function stableFailureCode(detail: string | null, status: number | null): string {
  const normalized = (detail ?? "").trim().toLowerCase();
  if (normalized === "insufficient_stock" || normalized === "out_of_stock") {
    return "out_of_stock";
  }
  if (KNOWN_FAILURE_CODES.has(normalized)) return normalized;
  if (/^[a-z][a-z0-9_]{2,59}$/.test(normalized) && normalized.includes("price")) {
    return "price_changed";
  }
  if (status === 409) return "provider_rejected";
  if (status === 400 || status === 422) return "provider_rejected";
  return "provider_rejected";
}

export function pickOrderLine(
  order: NormalizedProviderOrder,
  intent: ProviderIntentRef,
): NormalizedProviderOrderItem | null {
  if (order.items.length === 0) return null;
  if (order.items.length === 1) return order.items[0]!;
  if (intent.externalPriceId) {
    const match = order.items.find((item) => item.catalogItemId === intent.externalPriceId);
    if (match) return match;
  }
  return order.items[0]!;
}

/** Motivo estable que exige decisión humana (buzón lleno, espera, precio). */
export function actionRequiredReasonFor(order: NormalizedProviderOrder): string | null {
  if (order.actionRequiredReason) {
    const reason = order.actionRequiredReason.trim().toLowerCase();
    if (reason === "price_changed" || reason === "mailbox_full") return reason;
    if (reason === "waiting_for_stock") return "waiting_for_stock";
    return reason.replace(/[^a-z0-9_]/g, "_").slice(0, 60) || "action_required";
  }
  if (order.priceConfirmationRequired) return "price_changed";
  if (order.waitingForStock) return "waiting_for_stock";
  return null;
}

const FAILED_LINE_STATUSES = new Set(["failed", "cancelled", "refunded"]);
const FAILED_ORDER_STATUSES = new Set(["failed", "cancelled", "refunded"]);

/** Código estable si la orden/línea es terminal fallida; null si sigue viva o entregó. */
export function terminalFailureCodeFor(
  order: NormalizedProviderOrder,
  line: NormalizedProviderOrderItem | null,
): string | null {
  const lineFailed = line !== null && line.status !== null && FAILED_LINE_STATUSES.has(line.status);
  const orderFailed =
    order.status !== null &&
    FAILED_ORDER_STATUSES.has(order.status) &&
    (line === null || !line.status || !["completed", "delivered"].includes(line.status));
  if (!lineFailed && !orderFailed) return null;
  if (lineFailed) {
    return (
      line.failureCode ??
      order.failureCode ??
      (line.status === "cancelled" ? "cancelled" : line.status === "refunded" ? "refunded" : "provider_failed")
    );
  }
  return (
    order.failureCode ??
    line?.failureCode ??
    (order.status === "cancelled" ? "cancelled" : order.status === "refunded" ? "refunded" : "provider_failed")
  );
}

export function isOrderDelivered(
  order: NormalizedProviderOrder,
  line: NormalizedProviderOrderItem | null,
): boolean {
  if (order.status === "completed") return true;
  if (line?.status === "completed" || line?.status === "delivered") return true;
  return false;
}

export function orderExpectsCodes(
  order: NormalizedProviderOrder,
  line: NormalizedProviderOrderItem | null,
): boolean {
  if ((line?.deliveredCount ?? 0) > 0) return true;
  if (order.codes.length > 0) return true;
  if ((line?.codes.length ?? 0) > 0) return true;
  return false;
}

/** Contenido legible para `completeProviderDelivery` (cifrado por Entrega). */
export function buildProviderDeliveryContent(codes: string[]): Record<string, string> {
  if (codes.length === 0) return { Estado: "Entregado" };
  if (codes.length === 1) return { Código: codes[0]! };
  const content: Record<string, string> = {};
  codes.forEach((code, index) => {
    content[`Código ${index + 1}`] = code;
  });
  return content;
}

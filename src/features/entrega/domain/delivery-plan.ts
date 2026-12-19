import type { ItemPlan, OrderItemForPlan } from "./types";

/**
 * Ruteo por `fulfillment_type` (design §5.1).
 * Nunca inventa datos: un provider sin variante/precio externo falla tipado.
 */
export function planItem(item: OrderItemForPlan): ItemPlan {
  if (item.fulfillmentStatus === "delivered" || item.fulfillmentStatus === "cancelled") {
    return { kind: "skip", reason: "terminal" };
  }

  switch (item.fulfillmentType) {
    case "own_stock":
      if (
        item.manualFulfillmentType === "account_pool" ||
        item.manualFulfillmentType === "code_pool"
      ) {
        return { kind: "manual_stock" };
      }
      return { kind: "own_stock" };
    case "manual_chat":
      return { kind: "manual" };
    case "provider_code":
    case "provider_topup": {
      if (!item.providerVariantId || !item.externalPriceId) {
        return { kind: "fail", code: "PROVIDER_VARIANT_MISSING" };
      }
      return {
        kind: "provider",
        providerVariantId: item.providerVariantId,
        externalPriceId: item.externalPriceId,
      };
    }
    default:
      return { kind: "fail", code: "UNKNOWN_FULFILLMENT_TYPE" };
  }
}

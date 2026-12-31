export type FulfillmentType =
  | "own_stock"
  | "manual_chat"
  | "provider_code"
  | "provider_topup";

export type DeliveryOriginGroup = "admin" | "provider";

export const DELIVERY_GROUP_LABEL: Record<DeliveryOriginGroup, string> = {
  admin: "Admin",
  provider: "Proveedor",
};

export function deliveryOriginFor(fulfillmentType: string): DeliveryOriginGroup {
  return fulfillmentType === "provider_code" || fulfillmentType === "provider_topup"
    ? "provider"
    : "admin";
}

export function groupOrderItemsByOrigin<T extends { fulfillmentType: string }>(
  items: readonly T[],
): Record<DeliveryOriginGroup, T[]> {
  const grouped: Record<DeliveryOriginGroup, T[]> = { admin: [], provider: [] };
  for (const item of items) {
    grouped[deliveryOriginFor(item.fulfillmentType)].push(item);
  }
  return grouped;
}

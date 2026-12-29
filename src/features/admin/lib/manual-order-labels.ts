import type { PriceRegion } from "../../../lib/currency/region-pricing";
import type { OrderBuyerType, OrderOrigin } from "../application/list-orders";

export const ORDER_ORIGIN_LABEL: Record<OrderOrigin, string> = {
  storefront: "Tienda",
  admin: "Alta manual",
};

export const ORDER_BUYER_TYPE_LABEL: Record<OrderBuyerType, string> = {
  guest: "Invitado",
  customer: "Cliente",
  reseller: "Revendedor",
};

export const FULFILLMENT_TYPE_LABEL: Record<string, string> = {
  own_stock: "Stock propio",
  manual_chat: "Entrega manual",
  provider_code: "Código proveedor",
  provider_topup: "Recarga proveedor",
};

export const PRICE_REGION_LABEL: Record<PriceRegion, string> = {
  bolivia: "Bolivia",
  foreign: "Extranjero",
};

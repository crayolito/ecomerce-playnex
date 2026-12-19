"use server";

import { getOrder } from "../application/get-order";
import { clearOrderAttention } from "../application/clear-order-attention";
import { createManualOrder, type CreateManualOrderInput } from "../application/create-manual-order";
import {
  findManualOrderBuyersAction as findManualOrderBuyers,
  searchManualOrderVariantsAction as searchManualOrderVariants,
} from "../application/manual-order-options";
import {
  listOrders,
  type OrderBuyerType,
  type OrderDeliveryFilter,
  type OrderOrigin,
  type OrderStatus,
} from "../application/list-orders";
import { adminDeps } from "../data/admin-runtime";

export type OrdersListActionInput = {
  status?: OrderStatus;
  needsAttention?: boolean;
  currency?: "BOB" | "USD";
  email?: string;
  buyerType?: OrderBuyerType;
  origin?: OrderOrigin;
  provider?: string;
  productId?: string;
  delivery?: OrderDeliveryFilter;
  cursor?: string;
  limit?: number;
};

/**
 * Listado real de `/admin/pedidos` (AC-ORD-1). Authz, validación, paginación y
 * `no-store` viven en la capa de aplicación; el cliente solo manda filtros.
 */
export async function listOrdersAction(raw: OrdersListActionInput) {
  return listOrders(adminDeps(), raw);
}

/** Detalle del panel lateral (AC-ORD-2); solo `orderId` viaja desde el cliente. */
export async function getOrderAction(raw: { orderId: string }) {
  return getOrder(adminDeps(), raw);
}

/** Despeje de `needs_attention` (AC-ORD-3); allowlist `{ orderId, reason }`. */
export async function clearOrderAttentionAction(raw: { orderId: string; reason: string }) {
  return clearOrderAttention(adminDeps(), raw);
}

/** Alta manual de pedido por admin (S5); precios y totales se calculan en servidor. */
export async function createManualOrderAction(raw: CreateManualOrderInput) {
  return createManualOrder(adminDeps(), raw);
}

/** Búsqueda de variantes para el alta manual (solo admin). */
export async function searchManualOrderVariantsAction(raw: { q: string }) {
  return searchManualOrderVariants(adminDeps(), raw);
}

/** Resuelve un usuario registrado por email para el alta manual (solo admin). */
export async function findManualOrderBuyersAction(raw: { email: string }) {
  return findManualOrderBuyers(adminDeps(), raw);
}

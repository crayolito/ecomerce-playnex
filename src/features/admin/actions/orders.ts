"use server";

import { getOrder } from "../application/get-order";
import { listOrders, type OrderStatus } from "../application/list-orders";
import { adminDeps } from "../data/admin-runtime";

export type OrdersListActionInput = {
  status?: OrderStatus;
  needsAttention?: boolean;
  currency?: "BOB" | "USD";
  email?: string;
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

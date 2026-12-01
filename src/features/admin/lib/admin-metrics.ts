import {
  ADMIN_STOCK_LOW_THRESHOLD,
} from "../../../../data/admin";
import type {
  AdminInventoryRow,
  AdminOrderRow,
} from "../../../../data/admin.types";

/** Suma totalCentavos de pedidos con fecha === asOfDate (entero >= 0). */
export function sumSalesForDate(
  orders: AdminOrderRow[],
  asOfDate: string,
): number {
  const sum = orders
    .filter((order) => order.fecha === asOfDate)
    .reduce((acc, order) => acc + order.totalCentavos, 0);
  return Math.max(0, Math.round(sum));
}

export function countPendingOrders(orders: AdminOrderRow[]): number {
  return orders.filter((order) => order.estado === "pendiente").length;
}

export function countLowStock(
  inventory: AdminInventoryRow[],
  threshold: number = ADMIN_STOCK_LOW_THRESHOLD,
): number {
  return inventory.filter((row) => row.codigosDisponibles < threshold).length;
}

export function stockTone(
  disponibles: number,
  threshold: number = ADMIN_STOCK_LOW_THRESHOLD,
): "ok" | "warning" | "danger" {
  if (disponibles <= 0) return "danger";
  if (disponibles < threshold) return "warning";
  return "ok";
}

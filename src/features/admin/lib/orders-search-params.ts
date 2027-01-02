import { z } from "zod";
import {
  ORDER_BUYER_TYPES,
  ORDER_DELIVERY_FILTERS,
  ORDER_ORIGINS,
  ORDER_STATUSES,
  type OrderBuyerType,
  type OrderDeliveryFilter,
  type OrderOrigin,
  type OrderStatus,
} from "../application/list-orders";

export type RawOrdersSearchParams = Record<string, string | string[] | undefined>;

export type OrdersSearchFilters = {
  delivery?: OrderDeliveryFilter;
  status?: OrderStatus;
  email?: string;
  currency?: "BOB" | "USD";
  buyerType?: OrderBuyerType;
  origin?: OrderOrigin;
  provider?: string;
  productId?: string;
  needsAttention?: boolean;
};

function single(value: string | string[] | undefined): string | undefined {
  return typeof value === "string" ? value : undefined;
}

function pick<T extends string>(allowed: readonly T[], value: string | undefined): T | undefined {
  if (value === undefined) return undefined;
  return (allowed as readonly string[]).includes(value) ? (value as T) : undefined;
}

/**
 * Lee los filtros útiles del listado desde la URL. Todo valor fuera de allowlist
 * o con formato inválido se ignora: el servidor vuelve a validar en `listOrders`.
 */
export function parseOrdersSearchParams(raw: RawOrdersSearchParams): OrdersSearchFilters {
  const filters: OrdersSearchFilters = {};
  const delivery = pick(ORDER_DELIVERY_FILTERS, single(raw.delivery));
  if (delivery) filters.delivery = delivery;
  const status = pick(ORDER_STATUSES, single(raw.status));
  if (status) filters.status = status;
  const currency = pick(["BOB", "USD"] as const, single(raw.currency));
  if (currency) filters.currency = currency;
  const buyerType = pick(ORDER_BUYER_TYPES, single(raw.buyerType));
  if (buyerType) filters.buyerType = buyerType;
  const origin = pick(ORDER_ORIGINS, single(raw.origin));
  if (origin) filters.origin = origin;
  const email = single(raw.email);
  if (email && email.length <= 254 && z.email().safeParse(email).success) {
    filters.email = email;
  }
  const provider = single(raw.provider);
  if (provider && provider.length <= 64) filters.provider = provider;
  const productId = single(raw.productId);
  if (productId && z.uuid().safeParse(productId).success) filters.productId = productId;
  const attention = single(raw.needsAttention);
  if (attention === "1" || attention === "true") filters.needsAttention = true;
  else if (attention === "0" || attention === "false") filters.needsAttention = false;
  return filters;
}

/** Deep link al detalle de un pedido (`/admin/pedidos?orderId=<uuid>`). */
export function parseOrderIdParam(raw: string | string[] | undefined): string | null {
  const value = single(raw);
  if (!value) return null;
  return z.uuid().safeParse(value).success ? value : null;
}

/**
 * Ruta vieja `/admin/entregas-manuales` → `/admin/pedidos`: conserva solo los
 * filtros soportados por la tabla unificada y garantiza un filtro de entrega.
 */
export function buildLegacyEntregasRedirectUrl(raw: RawOrdersSearchParams): string {
  const filters = parseOrdersSearchParams(raw);
  const params = new URLSearchParams();
  params.set("delivery", filters.delivery ?? "manual_pending");
  if (filters.status) params.set("status", filters.status);
  if (filters.email) params.set("email", filters.email);
  if (filters.currency) params.set("currency", filters.currency);
  if (filters.buyerType) params.set("buyerType", filters.buyerType);
  if (filters.origin) params.set("origin", filters.origin);
  if (filters.provider) params.set("provider", filters.provider);
  if (filters.productId) params.set("productId", filters.productId);
  if (filters.needsAttention !== undefined) {
    params.set("needsAttention", filters.needsAttention ? "1" : "0");
  }
  return `/admin/pedidos?${params.toString()}`;
}

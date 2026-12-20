/**
 * Copy de estado del pedido (AC-SF-16). Cubre los 6 valores del CHECK de
 * `orders.status` y un fallback explícito: un estado desconocido se muestra como
 * "no disponible", nunca como si el pedido estuviera pagado.
 */
export const ORDER_STATUSES = [
  "pending_payment",
  "paid",
  "fulfilling",
  "completed",
  "expired",
  "cancelled",
] as const;

export type OrderStatus = (typeof ORDER_STATUSES)[number];

export type OrderStatusTone = "success" | "warning" | "danger" | "neutral";

export type OrderStatusCopy = {
  title: string;
  description: string;
  tone: OrderStatusTone;
};

const COPY_BY_STATUS: Record<OrderStatus, OrderStatusCopy> = {
  pending_payment: {
    title: "Esperando tu pago",
    description:
      "Todavía no registramos el pago. Si ya pagaste con QR, un administrador confirmará tu pago a la brevedad.",
    tone: "warning",
  },
  paid: {
    title: "Pago confirmado",
    description: "Recibimos tu pago. Estamos preparando tu pedido.",
    tone: "success",
  },
  fulfilling: {
    title: "Pedido en preparación",
    description: "Tu pedido está en preparación. Te avisamos cuando esté listo.",
    tone: "warning",
  },
  completed: {
    title: "Pedido completado",
    description: "Tu pedido está completo. Revisa la entrega más abajo.",
    tone: "success",
  },
  expired: {
    title: "El pago expiró",
    description:
      "Venció el tiempo para pagar y el pedido no se cobró. Puedes volver a comprar los productos desde esta pantalla.",
    tone: "danger",
  },
  cancelled: {
    title: "Pedido cancelado",
    description:
      "Este pedido fue cancelado. Si tienes dudas, escríbenos desde el detalle del pedido.",
    tone: "danger",
  },
};

export const UNKNOWN_ORDER_STATUS_COPY: OrderStatusCopy = {
  title: "Estado no disponible",
  description:
    "No pudimos identificar el estado del pedido. Actualiza la página en unos segundos.",
  tone: "neutral",
};

export function isOrderStatus(value: string): value is OrderStatus {
  return ORDER_STATUSES.some((status) => status === value);
}

/** `status` real de `orders`; cualquier otro valor cae al fallback explícito. */
export function orderStatusCopy(status: string): OrderStatusCopy {
  return isOrderStatus(status) ? COPY_BY_STATUS[status] : UNKNOWN_ORDER_STATUS_COPY;
}

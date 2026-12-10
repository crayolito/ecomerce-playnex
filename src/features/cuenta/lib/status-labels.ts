/**
 * Etiquetas de estado visibles. Los valores crudos de la DB se conservan en el
 * DTO; acá solo se traduce a copy. Un estado desconocido se muestra tal cual
 * (nunca se inventa uno nuevo).
 */
const ORDER_STATUS: Record<string, string> = {
  pending_payment: "Pendiente de pago",
  paid: "Pagado",
  fulfilling: "En preparación",
  completed: "Completado",
  expired: "Vencido",
  cancelled: "Cancelado",
};

const FULFILLMENT_STATUS: Record<string, string> = {
  pending: "Pendiente",
  reserved: "Reservado",
  processing: "Procesando",
  awaiting_manual: "Esperando entrega manual",
  delivered: "Entregado",
  failed: "Falló",
  cancelled: "Cancelado",
};

export function orderStatusLabel(status: string): string {
  return ORDER_STATUS[status] ?? status;
}

export function fulfillmentStatusLabel(status: string): string {
  return FULFILLMENT_STATUS[status] ?? status;
}

/** Tipos de solicitud de soporte (Entrega-Chat). Desconocido se muestra crudo. */
const CHAT_TOPIC: Record<string, string> = {
  manual_request: "Entrega manual",
  order_issue: "Problema con un pedido",
  general: "Consulta general",
};

const CHAT_STATUS: Record<string, string> = {
  open: "Abierta",
  closed: "Cerrada",
};

const REFUND_STATUS: Record<string, string> = {
  requested: "Reembolso en revisión",
  approved: "Reembolso aprobado",
  done: "Reembolso completado",
  rejected: "Reembolso rechazado",
};

export function chatTopicLabel(topic: string): string {
  return CHAT_TOPIC[topic] ?? topic;
}

export function chatStatusLabel(status: string): string {
  return CHAT_STATUS[status] ?? status;
}

export function refundStatusLabel(status: string): string {
  return REFUND_STATUS[status] ?? status;
}

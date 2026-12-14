/**
 * Etiquetas legibles del correo. Las uniones literales viven acá a propósito:
 * `src/lib` no puede importar `features/entrega/domain/types` (dependency-cruiser),
 * y un valor desconocido se muestra crudo en vez de inventar una etiqueta.
 */

const ITEM_STATUS_LABELS: Readonly<Record<string, string>> = {
  delivered: "Listo",
  awaiting_manual: "En preparación",
  pending: "En preparación",
  reserved: "En preparación",
  processing: "En preparación",
  failed: "En revisión",
  cancelled: "Cancelado",
};

const DELIVERY_TYPE_LABELS: Readonly<Record<string, string>> = {
  own_stock: "Entrega automática",
  provider_code: "Entrega automática",
  provider_topup: "Entrega automática",
  manual_chat: "Entrega manual",
};

/** `fulfillment_status` de `order_items` → etiqueta del correo. */
export function itemStatusLabel(status: string): string {
  return ITEM_STATUS_LABELS[status] ?? status;
}

/** `fulfillment_type` de `order_items` → etiqueta del correo. */
export function deliveryTypeLabel(type: string): string {
  return DELIVERY_TYPE_LABELS[type] ?? type;
}

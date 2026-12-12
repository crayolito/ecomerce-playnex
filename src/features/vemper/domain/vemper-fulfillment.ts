/**
 * Dominio de fulfillment Vemper (U5, `docs/proveedores/vemper-api.md` §5/§6).
 * Puro: mapea el intent + espejo al `POST /orders` y decide si una orden
 * normalizada es entregable. Sin IO, sin `Date.now()`.
 */

import type { NormalizedVemperOrder } from "./vemper-shape";

/** Contenido entregable de una gift card: `code` + `pin` + instrucciones. */
export type VemperDeliveryContent = {
  kind: "vemper_gift_card";
  code: string | null;
  pin: string | null;
  serialNumber: string | null;
  /** Instrucciones de canje del producto (`redeem`, §4.2). */
  redeem: string | null;
};

/**
 * Payload de `POST /orders` (§5): `order_id` = clave de idempotencia del
 * proveedor (idempotency_key del intent), `price_id` del espejo, keys reales
 * de `additional_fields` (§9.2). `quantity` ≥ 1 por CHECK de `order_items`.
 */
export function buildVemperCreateOrderPayload(input: {
  orderId: string;
  externalPriceId: string;
  quantity: number;
  inputData: Record<string, unknown>;
}): {
  order_id: string;
  products: {
    price_id: string;
    quantity: number;
    additional_fields?: Record<string, unknown>;
  }[];
} {
  const quantity = Math.max(1, Math.trunc(input.quantity) || 1);
  const additional =
    Object.keys(input.inputData).length > 0 ? { additional_fields: input.inputData } : {};
  return {
    order_id: input.orderId,
    products: [
      {
        price_id: input.externalPriceId,
        quantity,
        ...additional,
      },
    ],
  };
}

/**
 * ¿La orden normalizada ya trae contenido entregable? Gift cards: al menos una
 * con código/pin/serie. Recargas directas (`"Recarga Exitosa"`, §6): sin cards
 * con código ⇒ NO entregable por acá; el contenido llega por el webhook o el
 * sondeo lo marca completed con `redeem` como instrucción (el filter de
 * `normalizeVemperOrder` ya descartó cards sin datos).
 */
export function vemperDeliveryContent(
  order: NormalizedVemperOrder,
  redeem: string | null,
): VemperDeliveryContent | null {
  if (order.status !== "completed") return null;
  const card = order.giftCards.find((c) => c.code !== null || c.pin !== null || c.serialNumber !== null);
  if (!card) return null;
  return {
    kind: "vemper_gift_card",
    code: card.code,
    pin: card.pin,
    serialNumber: card.serialNumber,
    redeem,
  };
}

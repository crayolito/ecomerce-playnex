import {
  DELIVERY_ALREADY_DONE,
  DELIVERY_CONTENT_INVALID,
  DELIVERY_ITEM_NOT_MANUAL,
} from "../../../lib/errors/codes";
import { BusinessError } from "../../../lib/errors/problem";
import { insertAudit } from "../data/audit";
import type { Queryable } from "../data/db";
import { insertDeliveredDelivery, isUniqueViolation } from "../data/deliveries";
import {
  findOrderIdByItem,
  listItemStatusesByOrder,
  lockItemById,
  markItemDelivered,
} from "../data/order-items";
import { applyOrderState, lockOrderForUpdate } from "../data/orders";
import {
  buildManualEnvelope,
  normalizeManualFields,
  VIEW_MAX_LABEL,
  VIEW_MAX_VALUE,
} from "../domain/content-envelope";
import { nextOrderState } from "../domain/order-state";
import type { DeliveryField } from "../domain/types";
import { sealContent } from "../infra/keyring";
import { closeOnResolve } from "../../chat/application/close-on-resolve";
import { publishManualDeliveryMessage } from "../../chat/application/delivery-message";

export type ManualDeliveryResult = {
  orderId: string;
  itemId: string;
  deliveryId: string;
};

/**
 * TX-ManualDelivery (design §6.3). Corre dentro de una TX ya abierta.
 * `actorUserId` viene de la sesión admin, nunca del body.
 */
export async function deliverManual(
  db: Queryable,
  input: {
    itemId: string;
    actorUserId: string;
    fields: DeliveryField[];
    manualFulfillmentType?: "manual_topup";
    /** Entrega originada en el hilo `manual_request` (S7): el mensaje
     * `delivery` ya existe en el chat y no se publica un mensaje system extra. */
    fromChat?: boolean;
    ip: string | null;
    correlationId?: string | null;
  },
): Promise<ManualDeliveryResult> {
  // Mismo orden de locks que TX-Release: pedido → ítem.
  const orderId = await findOrderIdByItem(db, input.itemId);
  if (!orderId) throw new BusinessError(DELIVERY_ITEM_NOT_MANUAL);
  const order = await lockOrderForUpdate(db, orderId);
  if (!order) throw new BusinessError(DELIVERY_ITEM_NOT_MANUAL);

  const item = await lockItemById(db, input.itemId);
  if (!item) throw new BusinessError(DELIVERY_ITEM_NOT_MANUAL);
  if (item.fulfillmentType !== "manual_chat") {
    throw new BusinessError(DELIVERY_ITEM_NOT_MANUAL);
  }
  if (
    (item.manualFulfillmentType === "manual_topup" &&
      input.manualFulfillmentType !== "manual_topup") ||
    (input.manualFulfillmentType !== undefined &&
      item.manualFulfillmentType !== input.manualFulfillmentType)
  ) {
    throw new BusinessError(DELIVERY_ITEM_NOT_MANUAL);
  }
  if (item.fulfillmentStatus === "delivered") {
    throw new BusinessError(DELIVERY_ALREADY_DONE);
  }
  if (item.fulfillmentStatus !== "awaiting_manual") {
    throw new BusinessError(DELIVERY_ITEM_NOT_MANUAL);
  }

  let fields: DeliveryField[] | null;
  if (input.fromChat) {
    // Las filas vienen de `delivery_fields` ya validado del servidor; pueden
    // superar el tope de 20 filas del formulario directo (pools por cantidad).
    fields =
      Array.isArray(input.fields) && input.fields.length >= 1 && input.fields.length <= 1000
        ? input.fields.map((field) => ({
            label: typeof field.label === "string" ? field.label.trim() : "",
            value: typeof field.value === "string" ? field.value.trim() : "",
          }))
        : null;
    if (
      !fields ||
      fields.some(
        (field) =>
          field.label.length === 0 ||
          field.label.length > VIEW_MAX_LABEL ||
          field.value.length === 0 ||
          field.value.length > VIEW_MAX_VALUE,
      )
    ) {
      throw new BusinessError(DELIVERY_CONTENT_INVALID);
    }
  } else {
    fields = normalizeManualFields(input.fields);
  }
  if (!fields) throw new BusinessError(DELIVERY_CONTENT_INVALID);

  const contentEnc = sealContent(buildManualEnvelope(fields));

  let deliveryId: string;
  try {
    deliveryId = await insertDeliveredDelivery(db, {
      orderItemId: item.id,
      source: "admin_manual",
      contentEnc,
      deliveredBy: input.actorUserId,
    });
  } catch (error) {
    if (isUniqueViolation(error)) throw new BusinessError(DELIVERY_ALREADY_DONE);
    throw error;
  }

  if (!(await markItemDelivered(db, item.id, ["awaiting_manual"]))) {
    throw new BusinessError(DELIVERY_ALREADY_DONE);
  }

  const statuses = await listItemStatusesByOrder(db, item.orderId);
  const next = nextOrderState(
    order.status,
    statuses.map((row) => ({ status: row.status })),
  );
  if (next.kind === "transition") {
    await applyOrderState(db, item.orderId, next);
  }

  await insertAudit(db, {
    actorType: "user",
    actorUserId: input.actorUserId,
    action: "delivery.manual",
    entityType: "order_item",
    entityId: item.id,
    after: { deliveryId },
    ip: input.ip,
    correlationId: input.correlationId ?? null,
  });

  // F7: el contenido entregado se refleja como mensaje del hilo del pedido;
  // la fuente de verdad sigue siendo la fila `deliveries`. En la entrega desde
  // chat el mensaje `delivery` ya está publicado y es el que ve el comprador.
  if (!input.fromChat) {
    await publishManualDeliveryMessage(db, {
      orderId: item.orderId,
      orderItemId: item.id,
      fields,
      actorUserId: input.actorUserId,
    });
  }

  // AC-C8 + S5/S7: cierra el hilo manual del pedido sólo si ya no quedan
  // ítems `awaiting_manual`.
  await closeOnResolve(db, {
    orderId: item.orderId,
    correlationId: input.correlationId ?? null,
  });

  return { orderId: item.orderId, itemId: item.id, deliveryId };
}

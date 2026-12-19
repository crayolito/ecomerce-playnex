import {
  DELIVERY_ALREADY_DONE,
  DELIVERY_CONTENT_INVALID,
  DELIVERY_ITEM_NOT_MANUAL,
} from "../../../lib/errors/codes";
import { BusinessError } from "../../../lib/errors/problem";
import { closeOnResolve } from "../../chat/application/close-on-resolve";
import { publishManualDeliveryMessage } from "../../chat/application/delivery-message";
import { insertAudit } from "../data/audit";
import type { Queryable } from "../data/db";
import {
  findOrderIdByItem,
  listItemStatusesByOrder,
  lockItemById,
  markItemDelivered,
} from "../data/order-items";
import { applyOrderState, lockOrderForUpdate } from "../data/orders";
import { insertDeliveredDelivery, isUniqueViolation } from "../data/deliveries";
import {
  buildStockEnvelope,
  flattenForView,
} from "../domain/content-envelope";
import { nextOrderState } from "../domain/order-state";
import type { DeliveryField, ManualFulfillmentType } from "../domain/types";
import { ContentDecodeError, openContent, sealContent } from "../infra/keyring";
import { getActiveKey } from "../../../lib/crypto/data-keyring";
import { lockReservedUnits, markUnitsDelivered } from "../data/stock-units";

type ManualPoolType = Extract<ManualFulfillmentType, "account_pool" | "code_pool">;

export type ManualPoolUnitOption = {
  id: string;
  fields: DeliveryField[];
};

export type ManualPoolDeliveryResult = {
  orderId: string;
  itemId: string;
  deliveryId: string;
};

function isManualPoolType(value: ManualFulfillmentType | null): value is ManualPoolType {
  return value === "account_pool" || value === "code_pool";
}

async function lockManualPoolItem(db: Queryable, itemId: string) {
  const orderId = await findOrderIdByItem(db, itemId);
  if (!orderId) throw new BusinessError(DELIVERY_ITEM_NOT_MANUAL);
  const order = await lockOrderForUpdate(db, orderId);
  if (!order) throw new BusinessError(DELIVERY_ITEM_NOT_MANUAL);
  const item = await lockItemById(db, itemId);
  if (
    !item ||
    item.fulfillmentType !== "own_stock" ||
    !isManualPoolType(item.manualFulfillmentType)
  ) {
    throw new BusinessError(DELIVERY_ITEM_NOT_MANUAL);
  }
  if (item.fulfillmentStatus === "delivered") {
    throw new BusinessError(DELIVERY_ALREADY_DONE);
  }
  if (item.fulfillmentStatus !== "awaiting_manual") {
    throw new BusinessError(DELIVERY_ITEM_NOT_MANUAL);
  }
  return { order, item };
}

function decodeUnit(payloadEnc: Buffer): unknown {
  try {
    return openContent(payloadEnc).value;
  } catch (error) {
    if (error instanceof ContentDecodeError) {
      throw new BusinessError(DELIVERY_CONTENT_INVALID);
    }
    throw error;
  }
}

async function readReservedUnits(db: Queryable, itemId: string, quantity: number) {
  getActiveKey();
  const units = await lockReservedUnits(db, itemId);
  if (units.length !== quantity) {
    throw new BusinessError(DELIVERY_CONTENT_INVALID);
  }
  return units;
}

export async function listManualPoolUnitsForDelivery(
  db: Queryable,
  itemId: string,
): Promise<ManualPoolUnitOption[]> {
  const { item } = await lockManualPoolItem(db, itemId);
  const units = await readReservedUnits(db, item.id, item.quantity);
  return units.map((unit) => ({
    id: unit.id,
    fields: flattenForView(buildStockEnvelope([decodeUnit(unit.payloadEnc)])),
  }));
}

export async function deliverManualPool(
  db: Queryable,
  input: {
    itemId: string;
    unitIds: string[];
    actorUserId: string;
    ip: string | null;
    correlationId?: string | null;
  },
): Promise<ManualPoolDeliveryResult> {
  const { order, item } = await lockManualPoolItem(db, input.itemId);
  const units = await readReservedUnits(db, item.id, item.quantity);
  const uniqueIds = new Set(input.unitIds);
  if (
    uniqueIds.size !== input.unitIds.length ||
    input.unitIds.length !== item.quantity ||
    units.some((unit) => !uniqueIds.has(unit.id)) ||
    input.unitIds.some((unitId) => !units.some((unit) => unit.id === unitId))
  ) {
    throw new BusinessError(DELIVERY_CONTENT_INVALID);
  }

  const unitsById = new Map(units.map((unit) => [unit.id, unit]));
  const selected = input.unitIds.flatMap((unitId) => {
    const unit = unitsById.get(unitId);
    return unit ? [unit] : [];
  });
  if (selected.length !== item.quantity) {
    throw new BusinessError(DELIVERY_CONTENT_INVALID);
  }
  const payloads = selected.map((unit) => decodeUnit(unit.payloadEnc));
  const envelope = buildStockEnvelope(payloads);
  const contentEnc = sealContent(envelope);

  let deliveryId: string;
  try {
    deliveryId = await insertDeliveredDelivery(db, {
      orderItemId: item.id,
      source: "own_stock",
      contentEnc,
      deliveredBy: input.actorUserId,
    });
  } catch (error) {
    if (isUniqueViolation(error)) throw new BusinessError(DELIVERY_ALREADY_DONE);
    throw error;
  }

  const completed = await markUnitsDelivered(db, selected.map((unit) => unit.id));
  if (completed !== item.quantity) {
    throw new Error("stock_units entregadas no coinciden con la cantidad");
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
    after: { deliveryId, unitCount: selected.length },
    ip: input.ip,
    correlationId: input.correlationId ?? null,
  });

  const chatFields = payloads.flatMap((payload, index) =>
    flattenForView(buildStockEnvelope([payload])).map((field) => ({
      label: `Unidad ${index + 1} · ${field.label}`.slice(0, 40),
      value: field.value,
    })),
  );
  await publishManualDeliveryMessage(db, {
    orderId: item.orderId,
    orderItemId: item.id,
    fields: chatFields,
  });
  await closeOnResolve(db, {
    orderItemId: item.id,
    correlationId: input.correlationId ?? null,
  });

  return { orderId: item.orderId, itemId: item.id, deliveryId };
}

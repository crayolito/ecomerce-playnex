import { STOCK_UNITS_RELEASE_NOT_ALLOWED } from "../../../lib/errors/codes";
import { BusinessError } from "../../../lib/errors/problem";
import { insertAudit } from "../data/audit";
import type { Queryable } from "../data/db";
import { lockItemById } from "../data/order-items";
import { voidReservedUnits } from "../data/stock-units";

export type ReleaseStockResult = {
  orderId: string;
  itemId: string;
  units: number;
};

/**
 * TX-ReleaseItemStock (design §6.8, AC-E17). Corre dentro de una TX ya abierta.
 * `reserved → void` con motivo; nunca `available` (no se revende contenido ilegible).
 */
export async function releaseFailedItemStock(
  db: Queryable,
  input: {
    itemId: string;
    reason: string;
    actorUserId: string;
    ip: string | null;
    correlationId?: string | null;
  },
): Promise<ReleaseStockResult> {
  const reason = input.reason.trim();
  if (reason.length < 1 || reason.length > 300) {
    throw new BusinessError(STOCK_UNITS_RELEASE_NOT_ALLOWED);
  }

  const item = await lockItemById(db, input.itemId);
  if (!item) throw new BusinessError(STOCK_UNITS_RELEASE_NOT_ALLOWED);
  if (item.fulfillmentType !== "own_stock" || item.fulfillmentStatus !== "failed") {
    throw new BusinessError(STOCK_UNITS_RELEASE_NOT_ALLOWED);
  }

  const units = await voidReservedUnits(db, item.id, reason);
  if (units === 0) throw new BusinessError(STOCK_UNITS_RELEASE_NOT_ALLOWED);

  await insertAudit(db, {
    actorType: "user",
    actorUserId: input.actorUserId,
    action: "delivery.stock_released",
    entityType: "order_item",
    entityId: item.id,
    after: { units, reason },
    ip: input.ip,
    correlationId: input.correlationId ?? null,
  });

  return { orderId: item.orderId, itemId: item.id, units };
}

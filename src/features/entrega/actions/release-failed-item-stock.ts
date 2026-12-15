"use server";

import { z } from "zod";
import {
  releaseFailedItemStock,
  type ReleaseStockResult,
} from "../application/release-failed-item-stock";
import { runEntregaAdminAction, type ActionResult } from "./run-admin-action";

const releaseFailedItemStockInputSchema = z.object({
  itemId: z.string().uuid(),
  reason: z.string().trim().min(1).max(300),
});

/** AC-E17: `reserved → void` con motivo; nunca `available` ni automática. */
export async function releaseFailedItemStockAction(
  raw: unknown,
): Promise<ActionResult<ReleaseStockResult>> {
  return runEntregaAdminAction(raw, {
    action: "delivery.stock_released",
    rateLimitKey: (userId) => `delivery.stock-release:admin:${userId}`,
    schema: releaseFailedItemStockInputSchema,
    work: (client, input, actor, ip) =>
      releaseFailedItemStock(client, {
        itemId: input.itemId,
        reason: input.reason,
        actorUserId: actor.userId,
        ip,
        correlationId: actor.correlationId,
      }),
  });
}

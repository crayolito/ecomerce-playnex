"use server";

import { z } from "zod";
import { retryFailedItem, type RetryResult } from "../application/retry-failed-item";
import { runEntregaAdminAction, type ActionResult } from "./run-admin-action";

const retryFailedItemInputSchema = z.object({
  itemId: z.string().uuid(),
});

/** AC-E16: `failed → pending` solo para la allowlist reintentable. */
export async function retryFailedItemAction(
  raw: unknown,
): Promise<ActionResult<RetryResult>> {
  return runEntregaAdminAction(raw, {
    action: "delivery.retry",
    rateLimitKey: (userId) => `delivery.retry:admin:${userId}`,
    schema: retryFailedItemInputSchema,
    work: (client, input, actor, ip) =>
      retryFailedItem(client, {
        itemId: input.itemId,
        actorUserId: actor.userId,
        ip,
        correlationId: actor.correlationId,
      }),
  });
}

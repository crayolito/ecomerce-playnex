"use server";

import { z } from "zod";
import {
  deliverManualPool,
  listManualPoolUnitsForDelivery,
  type ManualPoolDeliveryResult,
  type ManualPoolUnitOption,
} from "../application/manual-pool-delivery";
import { runEntregaAdminAction, type ActionResult } from "./run-admin-action";

const itemInputSchema = z.object({
  itemId: z.string().uuid(),
});

const deliverPoolInputSchema = z.object({
  itemId: z.string().uuid(),
  unitIds: z.array(z.string().uuid()).min(1).max(100).refine(
    (unitIds) => new Set(unitIds).size === unitIds.length,
  ),
});

export async function listManualPoolUnitsAction(
  raw: unknown,
): Promise<ActionResult<ManualPoolUnitOption[]>> {
  return runEntregaAdminAction(raw, {
    action: "delivery.manual_pool.options",
    rateLimitKey: (userId) => `delivery.manual_pool.options:admin:${userId}`,
    schema: itemInputSchema,
    work: (client, input) =>
      listManualPoolUnitsForDelivery(client, input.itemId),
  });
}

export async function deliverManualPoolItemAction(
  raw: unknown,
): Promise<ActionResult<ManualPoolDeliveryResult>> {
  return runEntregaAdminAction(raw, {
    action: "delivery.manual_pool",
    rateLimitKey: (userId) => `delivery.manual_pool:admin:${userId}`,
    schema: deliverPoolInputSchema,
    work: (client, input, actor, ip) =>
      deliverManualPool(client, {
        itemId: input.itemId,
        unitIds: input.unitIds,
        actorUserId: actor.userId,
        ip,
        correlationId: actor.correlationId,
      }),
  });
}

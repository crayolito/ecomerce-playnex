"use server";

import { z } from "zod";
import { deliverManual, type ManualDeliveryResult } from "../application/deliver-manual";
import { runEntregaAdminAction, type ActionResult } from "./run-admin-action";

const fieldSchema = z.object({
  label: z.string().trim().min(1).max(40),
  value: z.string().trim().min(1).max(2000),
});

const deliverManualItemInputSchema = z.object({
  itemId: z.string().uuid(),
  fields: z.array(fieldSchema).min(1).max(20),
});

const deliverManualTopupInputSchema = z.object({
  itemId: z.string().uuid(),
  reference: z.string().trim().min(1).max(2000),
});

/** Entrega manual admin (AC-E5/AC-E6): `delivered_by` sale de la sesión, nunca del body. */
export async function deliverManualItemAction(
  raw: unknown,
): Promise<ActionResult<ManualDeliveryResult>> {
  return runEntregaAdminAction(raw, {
    action: "delivery.manual",
    rateLimitKey: (userId) => `delivery.manual:admin:${userId}`,
    schema: deliverManualItemInputSchema,
    work: (client, input, actor, ip) =>
      deliverManual(client, {
        itemId: input.itemId,
        fields: input.fields,
        actorUserId: actor.userId,
        ip,
        correlationId: actor.correlationId,
      }),
  });
}

/** Confirmación de recarga: la referencia queda cifrada y se publica en pedido/chat. */
export async function deliverManualTopupItemAction(
  raw: unknown,
): Promise<ActionResult<ManualDeliveryResult>> {
  return runEntregaAdminAction(raw, {
    action: "delivery.manual_topup",
    rateLimitKey: (userId) => `delivery.manual_topup:admin:${userId}`,
    schema: deliverManualTopupInputSchema,
    work: (client, input, actor, ip) =>
      deliverManual(client, {
        itemId: input.itemId,
        fields: [{ label: "Referencia de recarga", value: input.reference }],
        manualFulfillmentType: "manual_topup",
        actorUserId: actor.userId,
        ip,
        correlationId: actor.correlationId,
      }),
  });
}

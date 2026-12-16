import type { Queryable } from "../../entrega";
import { hasRecentProviderAudit, insertProviderAudit } from "../data/audit";

/**
 * Alertas U7 (AC-V26/AC-V27 reinterpretados por proveedor): UNA fila por
 * transición, deduplicada en `audit_log` vía `hasRecentProviderAudit`. Sin
 * secretos ni datos del cliente — el cuerpo es técnico y acotado.
 */

/** Ventana de dedup de las alertas de encargo (fallos, requiere-acción). */
export const ALERT_DEDUP_MINUTES = 60;

/** 7.2 — encargo agotado o fallido: alerta única por intent y ventana. */
export async function alertProviderFulfillmentFailed(
  db: Queryable,
  input: {
    providerOrderId: string;
    reason: string;
    retry?: number;
    correlationId?: string;
  },
): Promise<void> {
  const already = await hasRecentProviderAudit(db, {
    action: "provider.fulfillment.failed",
    entityType: "provider_order",
    entityId: input.providerOrderId,
    withinMinutes: ALERT_DEDUP_MINUTES,
  });
  if (already) return;
  await insertProviderAudit(db, {
    action: "provider.fulfillment.failed",
    entityType: "provider_order",
    entityId: input.providerOrderId,
    after: {
      reason: input.reason,
      retry: input.retry ?? null,
      correlationId: input.correlationId ?? null,
    },
    correlationId: input.correlationId ?? null,
  });
}

/** Corte por edad / webhook de estado no entregable: requiere acción humana. */
export async function alertProviderRequiresAction(
  db: Queryable,
  input: { providerOrderId: string; reason: string; correlationId?: string },
): Promise<void> {
  const already = await hasRecentProviderAudit(db, {
    action: "provider.order.requires_action",
    entityType: "provider_order",
    entityId: input.providerOrderId,
    withinMinutes: ALERT_DEDUP_MINUTES,
  });
  if (already) return;
  await insertProviderAudit(db, {
    action: "provider.order.requires_action",
    entityType: "provider_order",
    entityId: input.providerOrderId,
    after: { reason: input.reason, correlationId: input.correlationId ?? null },
    correlationId: input.correlationId ?? null,
  });
}

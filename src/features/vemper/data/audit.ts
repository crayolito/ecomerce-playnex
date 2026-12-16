import type { Queryable } from "../../entrega";

/**
 * `audit_log` es la superficie de alertas admin (mismo patrón que Entrega):
 * una fila por transición, dedup por `hasRecent`. Sin secretos ni datos del cliente.
 */
export type ProviderAuditInput = {
  action:
    | "provider.balance.low"
    | "provider.fulfillment.failed"
    | "provider.sync.failed"
    | "provider.variant.link"
    | "provider.breaker.opened"
    | "provider.order.requires_action"
    | "provider.products.auto_imported";
  entityType: "provider" | "provider_order" | "product_variant";
  entityId: string;
  after?: Record<string, unknown>;
  correlationId?: string | null;
};

export async function insertProviderAudit(db: Queryable, input: ProviderAuditInput): Promise<void> {
  const correlationId =
    typeof input.correlationId === "string" ? input.correlationId.trim() || null : null;
  await db.query(
    `INSERT INTO audit_log (actor_type, actor_user_id, action, entity_type, entity_id, before, after, ip, correlation_id)
     VALUES ('system', NULL, $1, $2, $3, NULL, $4::jsonb, NULL, $5)`,
    [
      input.action,
      input.entityType,
      input.entityId,
      input.after ? JSON.stringify(input.after) : null,
      correlationId,
    ],
  );
}

export async function hasRecentProviderAudit(
  db: Queryable,
  input: { action: string; entityType: string; entityId: string; withinMinutes: number },
): Promise<boolean> {
  const result = await db.query<{ exists: boolean }>(
    `SELECT EXISTS (
       SELECT 1 FROM audit_log
       WHERE action = $1 AND entity_type = $2 AND entity_id = $3
         AND created_at >= now() - ($4::int * interval '1 minute')
     ) AS exists`,
    [input.action, input.entityType, input.entityId, input.withinMinutes],
  );
  return result.rows[0]?.exists === true;
}

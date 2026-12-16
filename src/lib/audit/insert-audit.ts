import "server-only";
import type { Queryable } from "../db/queryable";

/**
 * Escritura de `audit_log` (append-only). Vive en `src/lib` porque la usan
 * módulos compartidos (auth/Google, cuenta) que no pueden importar `features`.
 * `features/entrega/data/audit.ts` reexporta esta implementación: una sola
 * fuente del INSERT.
 */
export type AuditInput = {
  actorType: "user" | "system" | "webhook";
  actorUserId: string | null;
  action: string;
  entityType: string;
  entityId: string | null;
  before?: unknown;
  after?: unknown;
  ip?: string | null;
  correlationId?: string | null;
};

export async function insertAudit(db: Queryable, input: AuditInput): Promise<void> {
  const correlationId =
    typeof input.correlationId === "string" ? input.correlationId.trim() || null : null;
  await db.query(
    `INSERT INTO audit_log
       (actor_type, actor_user_id, action, entity_type, entity_id, before, after, ip, correlation_id)
     VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7::jsonb, $8, $9)`,
    [
      input.actorType,
      input.actorUserId,
      input.action,
      input.entityType,
      input.entityId,
      input.before === undefined || input.before === null ? null : JSON.stringify(input.before),
      input.after === undefined || input.after === null ? null : JSON.stringify(input.after),
      input.ip ?? null,
      correlationId,
    ],
  );
}

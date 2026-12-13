import type { Queryable } from "./db";

/**
 * `audit_log` append-only: la escritura vive en `src/lib/audit` (compartida con
 * módulos que no pueden importar `features`); acá se reexporta para el resto
 * de Entrega.
 */
export { insertAudit } from "../../../lib/audit/insert-audit";
export type { AuditInput } from "../../../lib/audit/insert-audit";

export async function hasRecentAudit(
  db: Queryable,
  input: { action: string; entityType: string; entityId: string; withinHours: number },
): Promise<boolean> {
  const result = await db.query<{ exists: boolean }>(
    `SELECT EXISTS (
       SELECT 1 FROM audit_log
       WHERE action = $1 AND entity_type = $2 AND entity_id = $3
         AND created_at >= now() - ($4::int * interval '1 hour')
     ) AS exists`,
    [input.action, input.entityType, input.entityId, input.withinHours],
  );
  return result.rows[0]?.exists ?? false;
}

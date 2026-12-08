import type { Queryable } from "./db";

export type AuditInput = {
  actorType: "user" | "system" | "webhook";
  actorUserId: string | null;
  action: string;
  entityType: string;
  entityId: string | null;
  before?: unknown;
  after?: unknown;
  ip?: string | null;
};

/** `audit_log` append-only: metadata, nunca contenido entregado ni secretos. */
export async function insertAudit(db: Queryable, input: AuditInput): Promise<void> {
  await db.query(
    `INSERT INTO audit_log
       (actor_type, actor_user_id, action, entity_type, entity_id, before, after, ip)
     VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7::jsonb, $8)`,
    [
      input.actorType,
      input.actorUserId,
      input.action,
      input.entityType,
      input.entityId,
      input.before === undefined || input.before === null ? null : JSON.stringify(input.before),
      input.after === undefined || input.after === null ? null : JSON.stringify(input.after),
      input.ip ?? null,
    ],
  );
}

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

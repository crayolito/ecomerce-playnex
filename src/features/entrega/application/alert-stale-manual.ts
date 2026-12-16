import type { Queryable } from "../data/db";
import { hasRecentAudit, insertAudit } from "../data/audit";
import { getManualAlertMinutes } from "../data/settings";

export type StaleManualResult = { scanned: number; alerted: number; minutes: number };

/**
 * Alerta de `awaiting_manual` sin solicitud abierta (design §6.6).
 * Dedup por `audit_log` (6 h) + índice `ix_audit_entity`. No toca
 * `orders.needs_attention` (evita ruido) y nunca loguea datos del cliente.
 */
export async function alertStaleManual(
  db: Queryable,
  input: { limit?: number; correlationId?: string | null } = {},
): Promise<StaleManualResult> {
  const minutes = await getManualAlertMinutes(db);
  const limit = input.limit ?? 20;

  const stale = await db.query<{ id: string }>(
    `SELECT oi.id
     FROM order_items oi
     WHERE oi.fulfillment_status = 'awaiting_manual'
       AND oi.updated_at <= now() - ($1::int * interval '1 minute')
       AND NOT EXISTS (
         SELECT 1 FROM conversations c
         WHERE c.order_item_id = oi.id
           AND c.topic = 'manual_request'
           AND c.status = 'open'
       )
     ORDER BY oi.updated_at ASC
     LIMIT $2`,
    [minutes, limit],
  );

  let alerted = 0;
  for (const row of stale.rows) {
    const recentlyAlerted = await hasRecentAudit(db, {
      action: "delivery.manual.stale",
      entityType: "order_item",
      entityId: row.id,
      withinHours: 6,
    });
    if (recentlyAlerted) continue;
    await insertAudit(db, {
      actorType: "system",
      actorUserId: null,
      action: "delivery.manual.stale",
      entityType: "order_item",
      entityId: row.id,
      after: { minutes },
      correlationId: input.correlationId ?? null,
    });
    console.info(JSON.stringify({ type: "delivery.manual.stale", itemId: row.id }));
    alerted += 1;
  }

  return { scanned: stale.rows.length, alerted, minutes };
}

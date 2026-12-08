import type { Queryable } from "./db";

export type ReservedUnit = { id: string; payloadEnc: Buffer };

export async function lockReservedUnits(
  db: Queryable,
  orderItemId: string,
): Promise<ReservedUnit[]> {
  const result = await db.query<{ id: string; payload_enc: Buffer }>(
    `SELECT id, payload_enc
     FROM stock_units
     WHERE order_item_id = $1 AND status = 'reserved'
     ORDER BY created_at ASC, id ASC
     FOR UPDATE`,
    [orderItemId],
  );
  return result.rows.map((row) => ({ id: row.id, payloadEnc: row.payload_enc }));
}

export async function markUnitsDelivered(
  db: Queryable,
  unitIds: string[],
): Promise<number> {
  if (unitIds.length === 0) return 0;
  const result = await db.query(
    `UPDATE stock_units
     SET status = 'delivered', delivered_at = now(), reserved_until = NULL, updated_at = now()
     WHERE id = ANY($1::uuid[]) AND status = 'reserved'`,
    [unitIds],
  );
  return result.rowCount ?? 0;
}

/** AC-E17: `reserved → void` (nunca `available`: no se revende stock ilegible). */
export async function voidReservedUnits(
  db: Queryable,
  orderItemId: string,
  reason: string,
): Promise<number> {
  const result = await db.query(
    `UPDATE stock_units
     SET status = 'void', order_item_id = NULL, reserved_until = NULL,
         void_reason = $2, updated_at = now()
     WHERE order_item_id = $1 AND status = 'reserved'`,
    [orderItemId, reason],
  );
  return result.rowCount ?? 0;
}

export async function countReservedUnits(
  db: Queryable,
  orderItemId: string,
): Promise<number> {
  const result = await db.query<{ n: number }>(
    `SELECT count(*)::int AS n FROM stock_units
     WHERE order_item_id = $1 AND status = 'reserved'`,
    [orderItemId],
  );
  return result.rows[0]?.n ?? 0;
}

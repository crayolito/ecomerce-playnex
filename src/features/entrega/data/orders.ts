import type { OrderStatus } from "../domain/types";
import type { Queryable } from "./db";

export type LockedOrder = {
  id: string;
  status: OrderStatus;
  needsAttention: boolean;
};

export async function lockOrderForUpdate(
  db: Queryable,
  orderId: string,
): Promise<LockedOrder | null> {
  const result = await db.query<{
    id: string;
    status: OrderStatus;
    needs_attention: boolean;
  }>(
    `SELECT id, status, needs_attention
     FROM orders
     WHERE id = $1
     FOR UPDATE`,
    [orderId],
  );
  const row = result.rows[0];
  return row
    ? { id: row.id, status: row.status, needsAttention: row.needs_attention }
    : null;
}

export async function markOrderFulfilling(db: Queryable, orderId: string): Promise<boolean> {
  const result = await db.query(
    `UPDATE orders
     SET status = 'fulfilling', updated_at = now()
     WHERE id = $1 AND status = 'paid'`,
    [orderId],
  );
  return (result.rowCount ?? 0) > 0;
}

export type OrderStateUpdate = {
  status: "fulfilling" | "completed";
  setCompletedAt: boolean;
  raiseAttention: boolean;
};

export async function applyOrderState(
  db: Queryable,
  orderId: string,
  update: OrderStateUpdate,
): Promise<void> {
  await db.query(
    `UPDATE orders
     SET status = $2,
         completed_at = CASE
           WHEN $3::boolean AND completed_at IS NULL THEN now()
           ELSE completed_at
         END,
         needs_attention = needs_attention OR $4::boolean,
         updated_at = now()
     WHERE id = $1`,
    [orderId, update.status, update.setCompletedAt, update.raiseAttention],
  );
}

export async function raiseOrderAttention(db: Queryable, orderId: string): Promise<void> {
  await db.query(
    `UPDATE orders SET needs_attention = true, updated_at = now() WHERE id = $1`,
    [orderId],
  );
}

export type OrderOwnerRow = {
  id: string;
  publicCode: string;
  status: OrderStatus;
  userId: string | null;
  guestEmail: string | null;
  accessTokenHash: Buffer | null;
};

export async function findOrderForAccess(
  db: Queryable,
  where: { orderId: string } | { tokenHash: Buffer },
): Promise<OrderOwnerRow | null> {
  const result =
    "orderId" in where
      ? await db.query<OrderOwnerRow & { access_token_hash: Buffer | null }>(
          `SELECT id, public_code AS "publicCode", status, user_id AS "userId",
                  guest_email::text AS "guestEmail", access_token_hash
           FROM orders WHERE id = $1 LIMIT 1`,
          [where.orderId],
        )
      : await db.query<OrderOwnerRow & { access_token_hash: Buffer | null }>(
          `SELECT id, public_code AS "publicCode", status, user_id AS "userId",
                  guest_email::text AS "guestEmail", access_token_hash
           FROM orders WHERE access_token_hash = $1 LIMIT 1`,
          [where.tokenHash],
        );
  const row = result.rows[0];
  if (!row) return null;
  return {
    id: row.id,
    publicCode: row.publicCode,
    status: row.status,
    userId: row.userId,
    guestEmail: row.guestEmail,
    accessTokenHash: row.access_token_hash ?? null,
  };
}

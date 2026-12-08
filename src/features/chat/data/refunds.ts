import type { Queryable } from "../../entrega/data/db";
import type { RefundStatus } from "../domain/types";

export type RefundRow = {
  id: string;
  orderId: string;
  conversationId: string | null;
  status: RefundStatus;
  amountBob: string;
  destination: "wallet" | "original_method";
  processedAt: Date | null;
};

type RawRefund = {
  id: string;
  order_id: string;
  conversation_id: string | null;
  status: RefundStatus;
  amount_bob: string;
  destination: "wallet" | "original_method";
  processed_at: Date | null;
};

function mapRefund(row: RawRefund): RefundRow {
  return {
    id: row.id,
    orderId: row.order_id,
    conversationId: row.conversation_id,
    status: row.status,
    amountBob: row.amount_bob,
    destination: row.destination,
    processedAt: row.processed_at,
  };
}

/** Idempotencia de `refund_request`: `requested|done` activos de la conversación. */
export async function findActiveRefundByConversation(
  db: Queryable,
  conversationId: string,
): Promise<RefundRow | null> {
  const result = await db.query<RawRefund>(
    `SELECT id, order_id, conversation_id, status, amount_bob::text AS amount_bob,
            destination, processed_at
     FROM refunds
     WHERE conversation_id = $1 AND status IN ('requested', 'done')
     ORDER BY created_at DESC
     LIMIT 1`,
    [conversationId],
  );
  const row = result.rows[0];
  return row ? mapRefund(row) : null;
}

export async function findRefundById(
  db: Queryable,
  id: string,
): Promise<RefundRow | null> {
  const result = await db.query<RawRefund>(
    `SELECT id, order_id, conversation_id, status, amount_bob::text AS amount_bob,
            destination, processed_at
     FROM refunds WHERE id = $1 LIMIT 1`,
    [id],
  );
  const row = result.rows[0];
  return row ? mapRefund(row) : null;
}

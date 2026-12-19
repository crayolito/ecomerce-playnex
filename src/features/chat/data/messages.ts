import type { Queryable } from "../../entrega/data/db";
import type { ChatMessageSenderType } from "../domain/types";

export type MessageRow = {
  id: string;
  senderType: ChatMessageSenderType;
  body: string;
  createdAt: Date;
  readAt: Date | null;
};

type RawMessageRow = {
  id: string;
  sender_type: ChatMessageSenderType;
  body: string;
  created_at: Date;
  read_at: Date | null;
};

const SELECT_MESSAGE = `SELECT id::text AS id, sender_type, body, created_at, read_at
FROM messages`;

function mapMessage(row: RawMessageRow): MessageRow {
  return {
    id: row.id,
    senderType: row.sender_type,
    body: row.body,
    createdAt: row.created_at,
    readAt: row.read_at,
  };
}

export async function insertMessage(
  db: Queryable,
  input: {
    conversationId: string;
    senderType: ChatMessageSenderType;
    senderUserId: string | null;
    body: string;
  },
): Promise<MessageRow> {
  const result = await db.query<RawMessageRow>(
    `INSERT INTO messages (conversation_id, sender_type, sender_user_id, kind, body)
     VALUES ($1, $2, $3, 'text', $4)
     RETURNING id::text AS id, sender_type, body, created_at, read_at`,
    [
      input.conversationId,
      input.senderType,
      input.senderUserId,
      input.body,
    ],
  );
  return mapMessage(result.rows[0]);
}

export async function touchConversation(
  db: Queryable,
  conversationId: string,
): Promise<void> {
  await db.query(
    `UPDATE conversations
     SET last_message_at = now(), updated_at = now()
     WHERE id = $1`,
    [conversationId],
  );
}

export type ListMessagesDataInput = {
  conversationId: string;
  limit: number;
  before?: { createdAt: string; id: string };
  after?: { createdAt: string; id: string };
};

export type ListMessagesDataResult = {
  items: MessageRow[];
  nextCursor: { createdAt: string; id: string } | null;
  hasMore: boolean;
};

function cursorOf(row: MessageRow): { createdAt: string; id: string } {
  return { createdAt: row.createdAt.toISOString(), id: row.id };
}

/**
 * Lectura keyset por `(created_at, id)` — sin OFFSET. Usa el índice existente
 * `ix_messages_conversation (conversation_id, created_at)`.
 */
export async function listMessages(
  db: Queryable,
  input: ListMessagesDataInput,
): Promise<ListMessagesDataResult> {
  const fetchLimit = input.limit + 1;

  if (input.after) {
    const result = await db.query<RawMessageRow>(
      `${SELECT_MESSAGE}
       WHERE conversation_id = $1
         AND (created_at, id) > ($2::timestamptz, $3::bigint)
       ORDER BY created_at ASC, id ASC
       LIMIT $4`,
      [input.conversationId, input.after.createdAt, input.after.id, fetchLimit],
    );
    const rows = result.rows.map(mapMessage);
    const hasMore = rows.length > input.limit;
    const items = hasMore ? rows.slice(0, input.limit) : rows;
    return {
      items,
      nextCursor: hasMore && items.length > 0 ? cursorOf(items[items.length - 1]) : null,
      hasMore,
    };
  }

  if (input.before) {
    const result = await db.query<RawMessageRow>(
      `${SELECT_MESSAGE}
       WHERE conversation_id = $1
         AND (created_at, id) < ($2::timestamptz, $3::bigint)
       ORDER BY created_at DESC, id DESC
       LIMIT $4`,
      [input.conversationId, input.before.createdAt, input.before.id, fetchLimit],
    );
    const rows = result.rows.map(mapMessage);
    const hasMore = rows.length > input.limit;
    const page = hasMore ? rows.slice(0, input.limit) : rows;
    const items = [...page].reverse();
    return {
      items,
      nextCursor: hasMore && items.length > 0 ? cursorOf(items[0]) : null,
      hasMore,
    };
  }

  const result = await db.query<RawMessageRow>(
    `${SELECT_MESSAGE}
     WHERE conversation_id = $1
     ORDER BY created_at DESC, id DESC
     LIMIT $2`,
    [input.conversationId, fetchLimit],
  );
  const rows = result.rows.map(mapMessage);
  const hasMore = rows.length > input.limit;
  const page = hasMore ? rows.slice(0, input.limit) : rows;
  const items = [...page].reverse();
  return {
    items,
    nextCursor: hasMore && items.length > 0 ? cursorOf(items[0]) : null,
    hasMore,
  };
}

export async function findOpenConversationByOrder(
  db: Queryable,
  orderId: string,
): Promise<{ id: string } | null> {
  const result = await db.query<{ id: string }>(
    `SELECT id FROM conversations
     WHERE order_id = $1 AND status = 'open'
     ORDER BY created_at DESC LIMIT 1`,
    [orderId],
  );
  return result.rows[0] ?? null;
}

export async function findOpenConversationByOrderItem(
  db: Queryable,
  orderItemId: string,
): Promise<{ id: string } | null> {
  const result = await db.query<{ id: string }>(
    `SELECT id FROM conversations
     WHERE order_item_id = $1 AND topic = 'manual_request' AND status = 'open'
     ORDER BY created_at DESC LIMIT 1`,
    [orderItemId],
  );
  return result.rows[0] ?? null;
}

export async function insertThreadConversation(
  db: Queryable,
  input: {
    userId: string | null;
    guestEmail: string | null;
    orderId: string | null;
    orderItemId: string | null;
    topic: "order_issue" | "manual_request";
  },
): Promise<string> {
  const result = await db.query<{ id: string }>(
    `INSERT INTO conversations
       (user_id, guest_email, order_id, order_item_id, topic, status, access_token_hash)
     VALUES ($1, $2, $3, $4, $5, 'open', NULL)
     RETURNING id`,
    [
      input.userId,
      input.guestEmail,
      input.orderId,
      input.orderItemId,
      input.topic,
    ],
  );
  return result.rows[0].id;
}

export async function findAwaitingManualItemForOrder(
  db: Queryable,
  orderId: string,
): Promise<{ id: string } | null> {
  const result = await db.query<{ id: string }>(
    `SELECT id FROM order_items
     WHERE order_id = $1
       AND fulfillment_type = 'manual_chat'
       AND fulfillment_status = 'awaiting_manual'
     ORDER BY created_at ASC, id ASC
     LIMIT 1`,
    [orderId],
  );
  return result.rows[0] ?? null;
}

import type { Queryable } from "../../entrega/data/db";
import type {
  ChatDeliveryFields,
  ChatMessageKind,
  ChatMessageSenderType,
} from "../domain/types";

export type MessageRow = {
  id: string;
  conversationId: string;
  kind: ChatMessageKind;
  senderType: ChatMessageSenderType;
  body: string;
  imagePublicId: string | null;
  imageVersion: number | null;
  imageWidth: number | null;
  imageHeight: number | null;
  imageFormat: string | null;
  imageBytes: number | null;
  orderItemId: string | null;
  deliveryFields: ChatDeliveryFields | null;
  editedAt: Date | null;
  createdAt: Date;
  readAt: Date | null;
};

type RawMessageRow = {
  id: string;
  conversation_id: string;
  kind: ChatMessageKind;
  sender_type: ChatMessageSenderType;
  body: string;
  image_public_id: string | null;
  image_version: number | null;
  image_width: number | null;
  image_height: number | null;
  image_format: string | null;
  image_bytes: number | null;
  order_item_id: string | null;
  delivery_fields: ChatDeliveryFields | null;
  edited_at: Date | null;
  created_at: Date;
  read_at: Date | null;
};

const MESSAGE_COLUMNS = `id::text AS id, conversation_id::text AS conversation_id,
       kind, sender_type, body,
       image_public_id, image_version, image_width, image_height,
       image_format, image_bytes, order_item_id::text AS order_item_id,
       delivery_fields, edited_at, created_at, read_at`;

const SELECT_MESSAGE = `SELECT ${MESSAGE_COLUMNS}
FROM messages`;

function mapMessage(row: RawMessageRow): MessageRow {
  return {
    id: row.id,
    conversationId: row.conversation_id,
    kind: row.kind,
    senderType: row.sender_type,
    body: row.body,
    imagePublicId: row.image_public_id,
    imageVersion: row.image_version,
    imageWidth: row.image_width,
    imageHeight: row.image_height,
    imageFormat: row.image_format,
    imageBytes: row.image_bytes,
    orderItemId: row.order_item_id,
    deliveryFields: row.delivery_fields,
    editedAt: row.edited_at,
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
     RETURNING ${MESSAGE_COLUMNS}`,
    [
      input.conversationId,
      input.senderType,
      input.senderUserId,
      input.body,
    ],
  );
  return mapMessage(result.rows[0]);
}

export type InsertImageMessageInput = {
  conversationId: string;
  senderType: ChatMessageSenderType;
  senderUserId: string | null;
  body: string;
  publicId: string;
  version: number;
  width: number;
  height: number;
  format: string;
  bytes: number;
};

/** Mensaje `kind='image'` (S6): caption opcional en `body`, metadatos allowlist. */
export async function insertImageMessage(
  db: Queryable,
  input: InsertImageMessageInput,
): Promise<MessageRow> {
  const result = await db.query<RawMessageRow>(
    `INSERT INTO messages
       (conversation_id, sender_type, sender_user_id, kind, body,
        image_public_id, image_version, image_width, image_height, image_format, image_bytes)
     VALUES ($1, $2, $3, 'image', $4, $5, $6, $7, $8, $9, $10)
     RETURNING ${MESSAGE_COLUMNS}`,
    [
      input.conversationId,
      input.senderType,
      input.senderUserId,
      input.body,
      input.publicId,
      input.version,
      input.width,
      input.height,
      input.format,
      input.bytes,
    ],
  );
  return mapMessage(result.rows[0]);
}

/** Borrador de entrega (S7): un solo mensaje `delivery` por ítem (índice único). */
export async function insertDeliveryMessage(
  db: Queryable,
  input: {
    conversationId: string;
    senderUserId: string;
    body: string;
    orderItemId: string;
    deliveryFields: ChatDeliveryFields;
  },
): Promise<MessageRow> {
  const result = await db.query<RawMessageRow>(
    `INSERT INTO messages
       (conversation_id, sender_type, sender_user_id, kind, body,
        order_item_id, delivery_fields)
     VALUES ($1, 'admin', $2, 'delivery', $3, $4, $5::jsonb)
     RETURNING ${MESSAGE_COLUMNS}`,
    [
      input.conversationId,
      input.senderUserId,
      input.body,
      input.orderItemId,
      JSON.stringify(input.deliveryFields),
    ],
  );
  return mapMessage(result.rows[0]);
}

export async function updateDeliveryMessage(
  db: Queryable,
  input: {
    messageId: string;
    senderUserId: string;
    body: string;
    deliveryFields: ChatDeliveryFields;
  },
): Promise<MessageRow | null> {
  const result = await db.query<RawMessageRow>(
    `UPDATE messages
     SET body = $2, delivery_fields = $3::jsonb, sender_user_id = $4,
         edited_at = now()
     WHERE id = $1 AND kind = 'delivery'
     RETURNING ${MESSAGE_COLUMNS}`,
    [
      input.messageId,
      input.body,
      JSON.stringify(input.deliveryFields),
      input.senderUserId,
    ],
  );
  const row = result.rows[0];
  return row ? mapMessage(row) : null;
}

export async function findDeliveryMessageByItem(
  db: Queryable,
  orderItemId: string,
): Promise<MessageRow | null> {
  const result = await db.query<RawMessageRow>(
    `${SELECT_MESSAGE}
     WHERE kind = 'delivery' AND order_item_id = $1
     LIMIT 1`,
    [orderItemId],
  );
  const row = result.rows[0];
  return row ? mapMessage(row) : null;
}

export async function findDeliveryMessageForItem(
  db: Queryable,
  input: { conversationId: string; orderItemId: string },
): Promise<MessageRow | null> {
  const result = await db.query<RawMessageRow>(
    `${SELECT_MESSAGE}
     WHERE conversation_id = $1 AND kind = 'delivery' AND order_item_id = $2
     LIMIT 1`,
    [input.conversationId, input.orderItemId],
  );
  const row = result.rows[0];
  return row ? mapMessage(row) : null;
}

/** Borradores `delivery` del hilo (uno por ítem), para el contexto admin. */
export async function listDeliveryMessagesByConversation(
  db: Queryable,
  conversationId: string,
): Promise<MessageRow[]> {
  const result = await db.query<RawMessageRow>(
    `${SELECT_MESSAGE}
     WHERE conversation_id = $1 AND kind = 'delivery'
     ORDER BY created_at ASC, id ASC`,
    [conversationId],
  );
  return result.rows.map(mapMessage);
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

/** S5: el hilo manual vive por pedido; el ítem sólo resuelve su pedido. */
export async function findOpenConversationByOrderItem(
  db: Queryable,
  orderItemId: string,
): Promise<{ id: string } | null> {
  const result = await db.query<{ id: string }>(
    `SELECT c.id FROM conversations c
     WHERE c.topic = 'manual_request' AND c.status = 'open'
       AND c.order_id = (SELECT oi.order_id FROM order_items oi WHERE oi.id = $1)
     ORDER BY c.created_at ASC LIMIT 1`,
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
     ON CONFLICT DO NOTHING
     RETURNING id`,
    [
      input.userId,
      input.guestEmail,
      input.orderId,
      input.topic === "manual_request" ? null : input.orderItemId,
      input.topic,
    ],
  );
  const insertedId = result.rows[0]?.id;
  if (insertedId) return insertedId;
  // Carrera de unicidad (un hilo abierto por pedido/tema): re-leer el ganador.
  if (input.topic === "manual_request" && input.orderId) {
    const existing = await findOpenConversationByOrderItem(db, input.orderItemId ?? "");
    if (existing) return existing.id;
    const byOrder = await db.query<{ id: string }>(
      `SELECT id FROM conversations
       WHERE order_id = $1 AND topic = 'manual_request' AND status = 'open'
       ORDER BY created_at ASC LIMIT 1`,
      [input.orderId],
    );
    if (byOrder.rows[0]) return byOrder.rows[0].id;
  }
  throw new Error("conversation_insert_conflict");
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

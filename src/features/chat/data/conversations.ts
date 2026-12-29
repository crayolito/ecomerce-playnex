import type { Queryable } from "../../entrega/data/db";
import type {
  AdminConversationFilters,
  ChatStatus,
  ChatTopic,
  RefundStatus,
} from "../domain/types";

/** Quién cerró la solicitud (`0016`): tipo de actor + usuario cuando lo hay. */
export type ClosedByType = "customer" | "admin" | "system";

export type ConversationRow = {
  id: string;
  userId: string | null;
  guestEmail: string | null;
  orderId: string | null;
  orderItemId: string | null;
  topic: ChatTopic;
  status: ChatStatus;
  note: string | null;
  accessTokenHash: Buffer | null;
  closedAt: Date | null;
  closedByType: ClosedByType | null;
  lastMessageAt: Date | null;
  createdAt: Date;
};

export type ConversationWithRefundRow = ConversationRow & {
  /** Email del actor que cerró (solo admin UI); `NULL` para invitado/sistema. */
  closedByEmail: string | null;
  clientAnonymized: boolean;
  closedByAnonymized: boolean;
  refundId: string | null;
  refundStatus: RefundStatus | null;
  refundAmountBob: string | null;
  refundAmountUsd?: string | null;
  refundDestination: "wallet" | "original_method" | null;
  refundProcessedAt: Date | null;
  orderCode: string | null;
  clientEmail: string | null;
};

type RawRow = {
  id: string;
  user_id: string | null;
  guest_email: string | null;
  order_id: string | null;
  order_item_id: string | null;
  topic: ChatTopic;
  status: ChatStatus;
  note: string | null;
  access_token_hash: Buffer | null;
  closed_at: Date | null;
  closed_by_type: ClosedByType | null;
  closed_by_email: string | null;
  client_anonymized: boolean;
  closed_by_anonymized: boolean;
  last_message_at: Date | null;
  created_at: Date;
  refund_id: string | null;
  refund_status: RefundStatus | null;
  refund_amount_bob: string | null;
  refund_amount_usd: string | null;
  refund_destination: "wallet" | "original_method" | null;
  refund_processed_at: Date | null;
  order_code: string | null;
  client_email: string | null;
};

/**
 * Auto-cierre 24 h de `general` calculado al vuelo (S5): una general abierta
 * cuya última actividad (`COALESCE(last_message_at, created_at)`) quedó antes
 * de `now() - 24 h` se lee como cerrada por sistema, sin tick ni job.
 */
const GENERAL_STALE_SQL = `c.topic = 'general' AND COALESCE(c.last_message_at, c.created_at) < now() - interval '24 hours'`;
const EFFECTIVE_STATUS_SQL = `CASE WHEN c.status = 'open' AND ${GENERAL_STALE_SQL} THEN 'closed' ELSE c.status END`;
const EFFECTIVE_CLOSED_AT_SQL = `CASE WHEN c.status = 'open' AND ${GENERAL_STALE_SQL} THEN COALESCE(c.last_message_at, c.created_at) + interval '24 hours' ELSE c.closed_at END`;
const EFFECTIVE_CLOSED_BY_TYPE_SQL = `CASE WHEN c.status = 'open' AND ${GENERAL_STALE_SQL} THEN 'system' ELSE c.closed_by_type END`;
const EFFECTIVE_CLOSED_BY_EMAIL_SQL = `CASE WHEN c.status = 'open' AND ${GENERAL_STALE_SQL} THEN NULL ELSE ccl.email::text END`;

const SELECT_CONVERSATION = `SELECT c.id, c.user_id, c.guest_email::text AS guest_email, c.order_id,
       c.order_item_id, c.topic, ${EFFECTIVE_STATUS_SQL} AS status, c.note, c.access_token_hash,
       ${EFFECTIVE_CLOSED_AT_SQL} AS closed_at, ${EFFECTIVE_CLOSED_BY_TYPE_SQL} AS closed_by_type,
       ${EFFECTIVE_CLOSED_BY_EMAIL_SQL} AS closed_by_email,
       COALESCE(u.anonymized_at IS NOT NULL, false) AS client_anonymized,
       COALESCE(ccl.anonymized_at IS NOT NULL, false) AS closed_by_anonymized,
       c.last_message_at, c.created_at,
       r.id AS refund_id, r.status AS refund_status, r.amount_bob::text AS refund_amount_bob,
       r.amount_usd::text AS refund_amount_usd,
       r.destination AS refund_destination, r.processed_at AS refund_processed_at,
       o.public_code AS order_code,
       COALESCE(u.email::text, c.guest_email::text) AS client_email
FROM conversations c
LEFT JOIN LATERAL (
  SELECT id, status, amount_bob, amount_usd, destination, processed_at
  FROM refunds
  WHERE conversation_id = c.id
  ORDER BY created_at DESC
  LIMIT 1
) r ON true
LEFT JOIN orders o ON o.id = c.order_id
LEFT JOIN users u ON u.id = c.user_id
LEFT JOIN users ccl ON ccl.id = c.closed_by`;

function mapRow(row: RawRow): ConversationWithRefundRow {
  return {
    id: row.id,
    userId: row.user_id,
    guestEmail: row.guest_email,
    orderId: row.order_id,
    orderItemId: row.order_item_id,
    topic: row.topic,
    status: row.status,
    note: row.note,
    accessTokenHash: row.access_token_hash,
    closedAt: row.closed_at,
    closedByType: row.closed_by_type,
    closedByEmail: row.closed_by_email,
    clientAnonymized: row.client_anonymized,
    closedByAnonymized: row.closed_by_anonymized,
    lastMessageAt: row.last_message_at,
    createdAt: row.created_at,
    refundId: row.refund_id,
    refundStatus: row.refund_status,
    refundAmountBob: row.refund_amount_bob,
    refundAmountUsd: row.refund_amount_usd,
    refundDestination: row.refund_destination,
    refundProcessedAt: row.refund_processed_at,
    orderCode: row.order_code,
    clientEmail: row.client_email,
  };
}

export async function insertConversation(
  db: Queryable,
  input: {
    userId: string | null;
    guestEmail: string | null;
    orderId: string | null;
    orderItemId: string | null;
    topic: ChatTopic;
    note: string | null;
    accessTokenHash: Buffer | null;
  },
): Promise<ConversationRow | null> {
  const result = await db.query<RawRow>(
    `INSERT INTO conversations
       (user_id, guest_email, order_id, order_item_id, topic, note, access_token_hash)
     VALUES ($1, $2, $3, $4, $5, $6, $7)
     ON CONFLICT DO NOTHING
     RETURNING id, user_id, guest_email::text AS guest_email, order_id, order_item_id,
               topic, status, note, access_token_hash, closed_at,
               NULL::text AS closed_by_type, NULL::text AS closed_by_email,
               false AS client_anonymized, false AS closed_by_anonymized,
               NULL::timestamptz AS last_message_at, created_at,
               NULL::uuid AS refund_id, NULL::text AS refund_status,
               NULL::text AS refund_amount_bob, NULL::text AS refund_amount_usd, NULL::text AS refund_destination,
               NULL::timestamptz AS refund_processed_at, NULL::text AS order_code,
               NULL::text AS client_email`,
    [
      input.userId,
      input.guestEmail,
      input.orderId,
      input.orderItemId,
      input.topic,
      input.note,
      input.accessTokenHash,
    ],
  );
  const row = result.rows[0];
  return row ? mapRow(row) : null;
}

export async function findConversationById(
  db: Queryable,
  id: string,
): Promise<ConversationWithRefundRow | null> {
  const result = await db.query<RawRow>(
    `${SELECT_CONVERSATION} WHERE c.id = $1 LIMIT 1`,
    [id],
  );
  const row = result.rows[0];
  return row ? mapRow(row) : null;
}

export async function lockConversationById(
  db: Queryable,
  id: string,
): Promise<{ id: string; orderId: string | null; status: ChatStatus; topic: ChatTopic } | null> {
  const result = await db.query<{
    id: string;
    order_id: string | null;
    status: ChatStatus;
    topic: ChatTopic;
  }>(
    `SELECT id, order_id, status, topic FROM conversations WHERE id = $1 FOR UPDATE`,
    [id],
  );
  const row = result.rows[0];
  return row
    ? { id: row.id, orderId: row.order_id, status: row.status, topic: row.topic }
    : null;
}

export async function findOpenGeneralByUser(
  db: Queryable,
  userId: string,
): Promise<ConversationWithRefundRow | null> {
  const result = await db.query<RawRow>(
    `${SELECT_CONVERSATION}
     WHERE c.user_id = $1 AND c.topic = 'general' AND c.status = 'open'
       AND COALESCE(c.last_message_at, c.created_at) >= now() - interval '24 hours'
     ORDER BY c.created_at DESC LIMIT 1`,
    [userId],
  );
  const row = result.rows[0];
  return row ? mapRow(row) : null;
}

export async function findOpenByOrderIssue(
  db: Queryable,
  orderId: string,
): Promise<ConversationWithRefundRow | null> {
  const result = await db.query<RawRow>(
    `${SELECT_CONVERSATION}
     WHERE c.order_id = $1 AND c.topic = 'order_issue' AND c.status = 'open'
     ORDER BY c.created_at DESC LIMIT 1`,
    [orderId],
  );
  const row = result.rows[0];
  return row ? mapRow(row) : null;
}

/** Hilo `manual_request` abierto por pedido (S5: un solo hilo por pedido). */
export async function findOpenByManualOrder(
  db: Queryable,
  orderId: string,
): Promise<ConversationWithRefundRow | null> {
  const result = await db.query<RawRow>(
    `${SELECT_CONVERSATION}
     WHERE c.order_id = $1 AND c.topic = 'manual_request' AND c.status = 'open'
     ORDER BY c.created_at ASC LIMIT 1`,
    [orderId],
  );
  const row = result.rows[0];
  return row ? mapRow(row) : null;
}

/** Compatibilidad: resuelve el pedido del ítem y busca el hilo por pedido. */
export async function findOpenByManualItem(
  db: Queryable,
  orderItemId: string,
): Promise<ConversationWithRefundRow | null> {
  const result = await db.query<RawRow>(
    `${SELECT_CONVERSATION}
     WHERE c.topic = 'manual_request' AND c.status = 'open'
       AND c.order_id = (SELECT order_id FROM order_items WHERE id = $1)
     ORDER BY c.created_at ASC LIMIT 1`,
    [orderItemId],
  );
  const row = result.rows[0];
  return row ? mapRow(row) : null;
}

export async function listByUser(
  db: Queryable,
  userId: string,
  input: { limit: number; offset: number },
): Promise<ConversationWithRefundRow[]> {
  const result = await db.query<RawRow>(
    `${SELECT_CONVERSATION}
     WHERE c.user_id = $1
     ORDER BY c.created_at DESC
     LIMIT $2 OFFSET $3`,
    [userId, input.limit, input.offset],
  );
  return result.rows.map(mapRow);
}

export async function listByOrderId(
  db: Queryable,
  orderId: string,
  input: { limit: number; offset: number },
): Promise<ConversationWithRefundRow[]> {
  const result = await db.query<RawRow>(
    `${SELECT_CONVERSATION}
     WHERE c.order_id = $1
     ORDER BY c.created_at DESC
     LIMIT $2 OFFSET $3`,
    [orderId, input.limit, input.offset],
  );
  return result.rows.map(mapRow);
}

type AdminFilterSql = { where: string; params: unknown[] };

/** Filtros exactos con bind `$n`; `q` compara código o email sin búsqueda parcial. */
function buildAdminFilter(filters: AdminConversationFilters = {}): AdminFilterSql {
  const clauses: string[] = [];
  const params: unknown[] = [];

  if (filters.status) {
    params.push(filters.status);
    clauses.push(`(${EFFECTIVE_STATUS_SQL}) = $${params.length}`);
  }
  if (filters.topic) {
    params.push(filters.topic);
    clauses.push(`c.topic = $${params.length}`);
  }
  const q = filters.q?.trim();
  if (q) {
    params.push(q);
    clauses.push(
      `(o.public_code = $${params.length} OR u.email = $${params.length}::citext OR c.guest_email = $${params.length}::citext)`,
    );
  }

  return {
    where: clauses.length > 0 ? `WHERE ${clauses.join(" AND ")}` : "",
    params,
  };
}

export async function listForAdmin(
  db: Queryable,
  input: { limit: number; offset: number; filters?: AdminConversationFilters },
): Promise<ConversationWithRefundRow[]> {
  const filter = buildAdminFilter(input.filters);
  const limitParam = filter.params.length + 1;
  const offsetParam = filter.params.length + 2;
  const result = await db.query<RawRow>(
    `${SELECT_CONVERSATION}
     ${filter.where}
     ORDER BY c.created_at DESC, c.id DESC
     LIMIT $${limitParam} OFFSET $${offsetParam}`,
    [...filter.params, input.limit, input.offset],
  );
  return result.rows.map(mapRow);
}

export async function countForAdmin(
  db: Queryable,
  filters: AdminConversationFilters = {},
): Promise<number> {
  const filter = buildAdminFilter(filters);
  const result = await db.query<{ total: string }>(
    `SELECT count(*)::text AS total
     FROM conversations c
     LEFT JOIN orders o ON o.id = c.order_id
     LEFT JOIN users u ON u.id = c.user_id
     ${filter.where}`,
    filter.params,
  );
  return Number(result.rows[0]?.total ?? 0);
}

/** `0` filas ⇒ caller decide (inexistente, ajeno o ya cerrada). */
export async function closeOwnConversation(
  db: Queryable,
  input: { id: string; userId: string },
): Promise<number> {
  const result = await db.query(
    `UPDATE conversations
     SET status = 'closed', closed_at = now(), closed_by = $2,
         closed_by_type = 'customer', updated_at = now()
     WHERE id = $1 AND status = 'open' AND user_id = $2`,
    [input.id, input.userId],
  );
  return result.rowCount ?? 0;
}

export async function closeGuestConversation(
  db: Queryable,
  input: { id: string; tokenHash: Buffer },
): Promise<number> {
  const result = await db.query(
    `UPDATE conversations
     SET status = 'closed', closed_at = now(), closed_by = NULL,
         closed_by_type = 'customer', updated_at = now()
     WHERE id = $1 AND status = 'open' AND access_token_hash = $2`,
    [input.id, input.tokenHash],
  );
  return result.rowCount ?? 0;
}

/**
 * Cierre de invitado por dueño del pedido (`x-order-token`): cubre hilos
 * `general` (no aplican a invitado) y `order_issue` sólo si el caller ya
 * verificó que el pedido es de ese token. La regla por tema vive en use cases.
 */
export async function closeConversationAsOrderOwner(
  db: Queryable,
  input: { id: string; orderId: string },
): Promise<number> {
  const result = await db.query(
    `UPDATE conversations
     SET status = 'closed', closed_at = now(), closed_by = NULL,
         closed_by_type = 'customer', updated_at = now()
     WHERE id = $1 AND status = 'open' AND order_id = $2`,
    [input.id, input.orderId],
  );
  return result.rowCount ?? 0;
}

export async function closeConversationAsAdmin(
  db: Queryable,
  input: { id: string; adminUserId: string },
): Promise<number> {
  const result = await db.query(
    `UPDATE conversations
     SET status = 'closed', closed_at = now(), closed_by = $2,
         closed_by_type = 'admin', updated_at = now()
     WHERE id = $1 AND status = 'open'`,
    [input.id, input.adminUserId],
  );
  return result.rowCount ?? 0;
}

/** Cierre determinístico por resolución (AC-C8): entrega manual del ítem. */
export async function closeOpenByOrderItem(
  db: Queryable,
  orderItemId: string,
): Promise<string[]> {
  const result = await db.query<{ id: string }>(
    `UPDATE conversations
     SET status = 'closed', closed_at = now(), closed_by = NULL,
         closed_by_type = 'system', updated_at = now()
     WHERE topic = 'manual_request' AND status = 'open'
       AND order_id = (SELECT order_id FROM order_items WHERE id = $1)
       AND NOT EXISTS (
         SELECT 1 FROM order_items oi
         WHERE oi.order_id = conversations.order_id
           AND oi.fulfillment_status = 'awaiting_manual'
       )
     RETURNING id`,
    [orderItemId],
  );
  return result.rows.map((row) => row.id);
}

/** Cierre determinístico S7: hilos `manual_request` abiertos del pedido. */
export async function closeOpenManualByOrder(
  db: Queryable,
  orderId: string,
): Promise<string[]> {
  const result = await db.query<{ id: string }>(
    `UPDATE conversations
     SET status = 'closed', closed_at = now(), closed_by = NULL,
         closed_by_type = 'system', updated_at = now()
     WHERE order_id = $1 AND topic = 'manual_request' AND status = 'open'
     RETURNING id`,
    [orderId],
  );
  return result.rows.map((row) => row.id);
}

/** Cierre determinístico por resolución (AC-C8): refund `done|rejected`. */
export async function closeOpenByConversation(
  db: Queryable,
  conversationId: string,
): Promise<string[]> {
  const result = await db.query<{ id: string }>(
    `UPDATE conversations
     SET status = 'closed', closed_at = now(), closed_by = NULL,
         closed_by_type = 'system', updated_at = now()
     WHERE id = $1 AND status = 'open'
     RETURNING id`,
    [conversationId],
  );
  return result.rows.map((row) => row.id);
}

/**
 * Persiste el cierre de las generales vencidas del usuario (S5) antes de crear
 * una nueva: libera `uq_conversations_one_open_general_user` sin tick ni lote.
 */
export async function closeStaleGeneralByUser(
  db: Queryable,
  userId: string,
): Promise<{ id: string }[]> {
  const result = await db.query<{ id: string }>(
    `UPDATE conversations
     SET status = 'closed',
         closed_at = COALESCE(last_message_at, created_at) + interval '24 hours',
         closed_by = NULL, closed_by_type = 'system', updated_at = now()
     WHERE user_id = $1 AND topic = 'general' AND status = 'open'
       AND COALESCE(last_message_at, created_at) < now() - interval '24 hours'
     RETURNING id`,
    [userId],
  );
  return result.rows;
}

export async function countAwaitingManualByOrder(
  db: Queryable,
  orderId: string,
): Promise<number> {
  const result = await db.query<{ total: string }>(
    `SELECT count(*)::text AS total
     FROM order_items
     WHERE order_id = $1 AND fulfillment_status = 'awaiting_manual'`,
    [orderId],
  );
  return Number(result.rows[0]?.total ?? 0);
}

export async function lockOrderForChat(
  db: Queryable,
  orderId: string,
): Promise<boolean> {
  const result = await db.query<{ id: string }>(
    `SELECT id FROM orders WHERE id = $1 FOR UPDATE`,
    [orderId],
  );
  return result.rows.length > 0;
}

export type ChatOrderRow = {
  id: string;
  userId: string | null;
  guestEmail: string | null;
  status: string;
  accessTokenHash: Buffer | null;
};

const SELECT_CHAT_ORDER = `SELECT id, user_id, guest_email::text AS guest_email,
       status, access_token_hash
FROM orders`;

function mapOrder(row: {
  id: string;
  user_id: string | null;
  guest_email: string | null;
  status: string;
  access_token_hash: Buffer | null;
}): ChatOrderRow {
  return {
    id: row.id,
    userId: row.user_id,
    guestEmail: row.guest_email,
    status: row.status,
    accessTokenHash: row.access_token_hash,
  };
}

export async function findOrderForChatById(
  db: Queryable,
  orderId: string,
): Promise<ChatOrderRow | null> {
  const result = await db.query<{
    id: string;
    user_id: string | null;
    guest_email: string | null;
    status: string;
    access_token_hash: Buffer | null;
  }>(`${SELECT_CHAT_ORDER} WHERE id = $1 LIMIT 1`, [orderId]);
  const row = result.rows[0];
  return row ? mapOrder(row) : null;
}

export async function findOrderForChatByTokenHash(
  db: Queryable,
  tokenHash: Buffer,
): Promise<ChatOrderRow | null> {
  const result = await db.query<{
    id: string;
    user_id: string | null;
    guest_email: string | null;
    status: string;
    access_token_hash: Buffer | null;
  }>(`${SELECT_CHAT_ORDER} WHERE access_token_hash = $1 LIMIT 1`, [tokenHash]);
  const row = result.rows[0];
  return row ? mapOrder(row) : null;
}

export type ChatItemRow = {
  id: string;
  orderId: string;
  fulfillmentStatus: string;
  fulfillmentType: string;
};

export async function findItemForChat(
  db: Queryable,
  itemId: string,
): Promise<ChatItemRow | null> {
  const result = await db.query<{
    id: string;
    order_id: string;
    fulfillment_status: string;
    fulfillment_type: string;
  }>(
    `SELECT id, order_id, fulfillment_status, fulfillment_type
     FROM order_items WHERE id = $1 LIMIT 1`,
    [itemId],
  );
  const row = result.rows[0];
  return row
    ? {
        id: row.id,
        orderId: row.order_id,
        fulfillmentStatus: row.fulfillment_status,
        fulfillmentType: row.fulfillment_type,
      }
    : null;
}

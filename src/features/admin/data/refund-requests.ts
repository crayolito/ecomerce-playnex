import "server-only";
import type { Pool } from "pg";

/**
 * Cola de reembolsos del admin (AC-ORD-7, design §6.3b). Una fila por **solicitud
 * de ítem**; `amount_bob` es el prorrateo de la línea (lo fija Pagos), nunca un
 * total del pedido. Nada de contenido entregado, `payload_enc` ni `content_enc`.
 */

type DB = Pick<Pool, "query">;

export type RefundQueueStatus = "requested" | "approved";

export type RefundQueueFilters = {
  status: RefundQueueStatus;
  destination: "wallet" | "original_method" | null;
  /** `public_code` o email de contacto; `null` = sin búsqueda. */
  search: string | null;
};

export type RefundQueueRow = {
  refundId: string;
  orderId: string;
  orderCode: string;
  clientLabel: string;
  clientEmail: string | null;
  clientAnonymized: boolean;
  guestWhatsapp: string | null;
  amountBob: string;
  amountUsd: string | null;
  destination: string;
  requestedAt: string;
  itemTitle: string | null;
  itemStatus: string | null;
  itemDelivered: boolean;
  clientRegistered: boolean;
};

export type RefundQueueCursor = { createdAt: string; id: string };

/** Un `%`/`_` del usuario se busca literal: nunca se interpreta como comodín. */
function escapeLike(term: string): string {
  return term.replace(/[\\%_]/g, (char) => `\\${char}`);
}

function filterClause(filters: RefundQueueFilters): { where: string; params: unknown[] } {
  const params: unknown[] = [filters.status];
  const conditions = [`r.status = $1`];
  if (filters.destination) {
    params.push(filters.destination);
    conditions.push(`r.destination = $${params.length}`);
  }
  if (filters.search) {
    params.push(`%${escapeLike(filters.search)}%`);
    const param = `$${params.length}`;
    conditions.push(
      `(o.public_code ILIKE ${param} OR COALESCE(u.email::text, o.guest_email::text) ILIKE ${param})`,
    );
  }
  return { where: ` WHERE ${conditions.join(" AND ")}`, params };
}

/**
 * `refunds.guest_whatsapp` la crea Entrega (`0007`). Si no está aplicada, la
 * columna sale `null` — "no disponible", nunca inventada (NV-ADM-9).
 */
async function hasGuestWhatsapp(db: DB): Promise<boolean> {
  const result = await db.query<{ ok: number }>(
    `SELECT 1 AS ok FROM information_schema.columns
     WHERE table_schema = 'public' AND table_name = 'refunds'
       AND column_name = 'guest_whatsapp'
     LIMIT 1`,
  );
  return result.rows.length > 0;
}

/** Keyset `(created_at ASC, id ASC)` = FIFO estable: lo nuevo entra al final. */
export async function readRefundQueue(
  db: DB,
  input: { filters: RefundQueueFilters; cursor?: RefundQueueCursor; limit: number },
): Promise<{ items: RefundQueueRow[]; nextCursor: RefundQueueCursor | null }> {
  const whatsapp = await hasGuestWhatsapp(db);
  const { where, params } = filterClause(input.filters);
  let clause = where;
  if (input.cursor) {
    params.push(input.cursor.createdAt, input.cursor.id);
    const [createdAtParam, idParam] = [`$${params.length - 1}`, `$${params.length}`];
    clause += ` AND (r.created_at, r.id) > (${createdAtParam}::timestamptz, ${idParam}::uuid)`;
  }
  params.push(input.limit + 1);
  const result = await db.query<RefundQueueRow>(
    `SELECT r.id::text AS "refundId",
            r.order_id::text AS "orderId",
            o.public_code AS "orderCode",
            CASE WHEN o.user_id IS NULL THEN 'Invitado'
                 ELSE COALESCE(NULLIF(btrim(u.full_name), ''), 'Cliente registrado')
            END AS "clientLabel",
            COALESCE(u.email::text, o.guest_email::text) AS "clientEmail",
            COALESCE(u.anonymized_at IS NOT NULL, false) AS "clientAnonymized",
            ${whatsapp ? "r.guest_whatsapp" : "NULL::text"} AS "guestWhatsapp",
            r.amount_bob::text AS "amountBob",
            r.amount_usd::text AS "amountUsd",
            r.destination,
            r.created_at::text AS "requestedAt",
            oi.product_title AS "itemTitle",
            oi.fulfillment_status AS "itemStatus",
            COALESCE(oi.fulfillment_status = 'delivered', false) AS "itemDelivered",
            (o.user_id IS NOT NULL) AS "clientRegistered"
       FROM refunds r
       JOIN orders o ON o.id = r.order_id
       LEFT JOIN order_items oi ON oi.id = r.order_item_id
       LEFT JOIN users u ON u.id = o.user_id
       ${clause}
      ORDER BY r.created_at ASC, r.id ASC
      LIMIT $${params.length}`,
    params,
  );
  const items = result.rows.slice(0, input.limit);
  const last = items.at(-1);
  return {
    items,
    nextCursor:
      result.rows.length > input.limit && last
        ? { createdAt: last.requestedAt, id: last.refundId }
        : null,
  };
}

/** Mismo `WHERE` que la lectura (sin cursor ni limit): el badge no puede divergir. */
export async function countRefundQueue(db: DB, filters: RefundQueueFilters): Promise<number> {
  const { where, params } = filterClause(filters);
  const result = await db.query<{ count: number }>(
    `SELECT count(*)::int AS count
       FROM refunds r
       JOIN orders o ON o.id = r.order_id
       LEFT JOIN users u ON u.id = o.user_id${where}`,
    params,
  );
  return result.rows[0]?.count ?? 0;
}

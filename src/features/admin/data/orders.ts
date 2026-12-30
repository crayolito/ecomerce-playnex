import "server-only";
import type { Pool } from "pg";

/**
 * Lecturas de pedidos (AC-ORD-1/2, design §6.3). Parametrizadas: ningún filtro se
 * concatena. Allowlist de columnas: `deliveries.content_enc` y `stock_units.payload_enc`
 * no aparecen en ninguna query de este módulo.
 */

type DB = Pick<Pool, "query">;

export type OrderOrigin = "storefront" | "admin";
export type OrderBuyerType = "guest" | "customer" | "reseller";
export type OrderDeliveryFilter = "manual_pending" | "failed";

export type OrderListFilters = {
  status: string | null;
  needsAttention: boolean | null;
  currency: string | null;
  email: string | null;
  buyerType: OrderBuyerType | null;
  origin: OrderOrigin | null;
  /** Filtro por proveedor (centralone | hexz | zonamovie): EXISTS sobre ítems → variante → provider_variants. */
  provider: string | null;
  /** UUID de producto o de variante: EXISTS por `product_id` o `variant_id`. */
  productId: string | null;
  /** Cola operativa: manual pendiente o fallo de fulfillment en pedidos vivos. */
  delivery: OrderDeliveryFilter | null;
};

export type OrderListRow = {
  id: string;
  publicCode: string;
  status: string;
  currency: string;
  total: string;
  needsAttention: boolean;
  createdAt: string;
  clientEmail: string | null;
  clientAnonymized: boolean;
  origin: string;
  buyerType: string;
};

export type OrderCursor = { createdAt: string; id: string };

const ORDER_SELECT = `SELECT o.id::text AS "id",
       o.public_code AS "publicCode",
       o.status,
       o.currency,
       o.total::text AS "total",
       o.needs_attention AS "needsAttention",
       o.created_at::text AS "createdAt",
       COALESCE(u.email::text, o.guest_email::text) AS "clientEmail",
       COALESCE(u.anonymized_at IS NOT NULL, false) AS "clientAnonymized",
       o.origin AS "origin",
       o.buyer_type AS "buyerType"
  FROM orders o
  LEFT JOIN users u ON u.id = o.user_id`;

/**
 * Filtros de la lista y del conteo salen del mismo builder: el total del "ver más"
 * no puede divergir de las filas que se ven.
 */
function filterClause(filters: OrderListFilters): { where: string; params: unknown[] } {
  const params: unknown[] = [];
  const conditions: string[] = [];
  if (filters.status) {
    params.push(filters.status);
    conditions.push(`o.status = $${params.length}`);
  }
  if (filters.needsAttention !== null) {
    params.push(filters.needsAttention);
    conditions.push(`o.needs_attention = $${params.length}`);
  }
  if (filters.currency) {
    params.push(filters.currency);
    conditions.push(`o.currency = $${params.length}`);
  }
  if (filters.email) {
    params.push(filters.email);
    // Mismo parámetro para ambos lados: la búsqueda no distingue invitado de registrado.
    conditions.push(`(o.guest_email = $${params.length}::citext OR u.email = $${params.length}::citext)`);
  }
  if (filters.buyerType) {
    params.push(filters.buyerType);
    conditions.push(`o.buyer_type = $${params.length}`);
  }
  if (filters.origin) {
    params.push(filters.origin);
    conditions.push(`o.origin = $${params.length}`);
  }
  if (filters.productId) {
    params.push(filters.productId);
    const p = `$${params.length}`;
    conditions.push(
      `EXISTS (
        SELECT 1
        FROM order_items oi
        JOIN product_variants pv ON pv.id = oi.variant_id
        WHERE oi.order_id = o.id
          AND (pv.product_id = ${p}::uuid OR oi.variant_id = ${p}::uuid)
      )`,
    );
  }
  if (filters.provider) {
    params.push(filters.provider);
    const p = `$${params.length}`;
    conditions.push(
      `EXISTS (
        SELECT 1
        FROM order_items oi
        JOIN product_variants pv ON pv.id = oi.variant_id
        JOIN provider_variants prv ON prv.id = pv.provider_variant_id
        WHERE oi.order_id = o.id
          AND prv.provider = ${p}
      )`,
    );
  }
  if (filters.delivery === "manual_pending") {
    conditions.push(
      `o.status NOT IN ('cancelled', 'expired')
       AND EXISTS (
         SELECT 1 FROM order_items oi
         WHERE oi.order_id = o.id
           AND oi.fulfillment_type = 'manual_chat'
           AND oi.fulfillment_status = 'awaiting_manual'
       )`,
    );
  } else if (filters.delivery === "failed") {
    conditions.push(
      `o.status NOT IN ('cancelled', 'expired')
       AND EXISTS (
         SELECT 1 FROM order_items oi
         WHERE oi.order_id = o.id
           AND oi.fulfillment_status = 'failed'
       )`,
    );
  }
  return { where: conditions.length ? ` WHERE ${conditions.join(" AND ")}` : "", params };
}

/** Keyset `(created_at DESC, id DESC)`: una fila nueva al tope no desplaza páginas. */
export async function readOrders(
  db: DB,
  input: { filters: OrderListFilters; cursor?: OrderCursor; limit: number },
): Promise<{ items: OrderListRow[]; nextCursor: OrderCursor | null }> {
  const { where, params } = filterClause(input.filters);
  let clause = where;
  if (input.cursor) {
    params.push(input.cursor.createdAt, input.cursor.id);
    const [createdAtParam, idParam] = [`$${params.length - 1}`, `$${params.length}`];
    clause += `${where ? " AND" : " WHERE"} (o.created_at, o.id) < (${createdAtParam}::timestamptz, ${idParam}::uuid)`;
  }
  params.push(input.limit + 1);
  const result = await db.query<OrderListRow>(
    `${ORDER_SELECT}${clause}
     ORDER BY o.created_at DESC, o.id DESC
     LIMIT $${params.length}`,
    params,
  );
  const items = result.rows.slice(0, input.limit);
  const last = items.at(-1);
  return {
    items,
    nextCursor:
      result.rows.length > input.limit && last ? { createdAt: last.createdAt, id: last.id } : null,
  };
}

export async function countOrders(db: DB, filters: OrderListFilters): Promise<number> {
  const { where, params } = filterClause(filters);
  const result = await db.query<{ count: number }>(
    `SELECT count(*)::int AS count FROM orders o LEFT JOIN users u ON u.id = o.user_id${where}`,
    params,
  );
  return result.rows[0]?.count ?? 0;
}

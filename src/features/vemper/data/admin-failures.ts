import type { Queryable } from "../../entrega";

/**
 * Cola admin de fallos de proveedores (7.3, U7): encargos que necesitan una
 * decisión humana. Token-only para el cliente: el comprador nunca ve el nombre
 * ni ids del proveedor (NV — 7.5), sólo su código de orden y el motivo técnico.
 */
export type AdminProviderFailure = {
  id: string;
  provider: string;
  status: "failed" | "requires_action";
  lastError: string | null;
  retryCount: number;
  orderPublicCode: string | null;
  updatedAt: string;
};

type Row = {
  id: string;
  provider: string;
  status: AdminProviderFailure["status"];
  last_error: string | null;
  retry_count: number;
  order_public_code: string | null;
  updated_at: string;
};

function toFailure(row: Row): AdminProviderFailure {
  return {
    id: row.id,
    provider: row.provider,
    status: row.status,
    lastError: row.last_error,
    retryCount: row.retry_count,
    orderPublicCode: row.order_public_code,
    updatedAt: row.updated_at,
  };
}

/**
 * Encargos vivos para la cola admin: `failed` (agotados o definitivos) y
 * `requires_action` (edad máxima). Keyset por `updated_at DESC` (C6) con límite.
 */
export async function listProviderFailures(
  db: Queryable,
  input: { limit?: number } = {},
): Promise<AdminProviderFailure[]> {
  const limit = Math.min(100, Math.max(1, input.limit ?? 50));
  const result = await db.query<Row>(
    `SELECT po.id, po.provider, po.status, po.last_error, po.retry_count,
            o.public_code AS order_public_code, po.updated_at::text AS updated_at
     FROM provider_orders po
     LEFT JOIN order_items oi ON oi.id = po.order_item_id
     LEFT JOIN orders o ON o.id = oi.order_id
     WHERE po.status IN ('failed', 'requires_action')
     ORDER BY po.updated_at DESC
     LIMIT $1::int`,
    [limit],
  );
  return result.rows.map(toFailure);
}

/** Una fila de la cola (para la mutación de resolución, con guard de estado). */
export async function getProviderFailure(
  db: Queryable,
  id: string,
): Promise<AdminProviderFailure | null> {
  const result = await db.query<Row>(
    `SELECT po.id, po.provider, po.status, po.last_error, po.retry_count,
            o.public_code AS order_public_code, po.updated_at::text AS updated_at
     FROM provider_orders po
     LEFT JOIN order_items oi ON oi.id = po.order_item_id
     LEFT JOIN orders o ON o.id = oi.order_id
     WHERE po.id = $1::uuid`,
    [id],
  );
  const row = result.rows[0];
  return row && (row.status === "failed" || row.status === "requires_action")
    ? toFailure(row)
    : null;
}

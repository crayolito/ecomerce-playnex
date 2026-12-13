import "server-only";
import type { Pool } from "pg";

/**
 * Lecturas de clientes de `/admin/clientes` (AC-CLI-1/2/8, design §6.2).
 * Allowlist de columnas: `password_hash`, `phone`, tokens y `sessions` no aparecen.
 * El email sale en claro; el enmascarado de anonimizados es de la capa de aplicación.
 */

type DB = Pick<Pool, "query">;

export type CustomerListFilters = {
  q: string | null;
  role: string | null;
  status: string | null;
};

export type CustomerListRow = {
  id: string;
  name: string | null;
  email: string;
  anonymized: boolean;
  role: string;
  status: string;
  createdAt: string;
  lastLoginAt: string | null;
  spentBob: string;
  spentUsd: string;
};

export type CustomerCursor = { createdAt: string; id: string };

const CUSTOMER_SELECT = `SELECT u.id::text AS "id",
       u.full_name AS "name",
       u.email::text AS "email",
       (u.anonymized_at IS NOT NULL) AS "anonymized",
       u.role,
       u.status,
       u.created_at::text AS "createdAt",
       u.last_login_at::text AS "lastLoginAt",
       COALESCE(s.spent_bob, 0)::numeric(14,2)::text AS "spentBob",
       COALESCE(s.spent_usd, 0)::numeric(14,2)::text AS "spentUsd"
  FROM users u
  LEFT JOIN LATERAL (
       -- Estados con dinero real (AC-CLI-8); nunca pending_payment/expired/cancelled.
       SELECT sum(o.total) FILTER (WHERE o.currency = 'BOB') AS spent_bob,
              sum(o.total) FILTER (WHERE o.currency = 'USD') AS spent_usd
         FROM orders o
        WHERE o.user_id = u.id
          AND o.status IN ('paid', 'fulfilling', 'completed')
  ) s ON true`;

/**
 * Mismo builder para la página y el total: el contador no puede divergir de las filas.
 * `deleted_at IS NULL` = AC-CLI-2 "no se lista por defecto".
 */
function filterClause(filters: CustomerListFilters): { where: string; params: unknown[] } {
  const params: unknown[] = [];
  const conditions: string[] = ["u.deleted_at IS NULL"];
  if (filters.q) {
    params.push(filters.q.toLowerCase());
    // `strpos` = texto literal, sin comodines: buscar `%` no devuelve toda la tabla.
    conditions.push(
      `strpos(lower(coalesce(u.full_name, '') || ' ' || u.email::text), $${params.length}) > 0`,
    );
  }
  if (filters.role) {
    params.push(filters.role);
    conditions.push(`u.role = $${params.length}`);
  }
  if (filters.status) {
    params.push(filters.status);
    conditions.push(`u.status = $${params.length}`);
  }
  return { where: ` WHERE ${conditions.join(" AND ")}`, params };
}

/**
 * Keyset `(created_at DESC, id ASC)` — el orden del índice `ix_users_created_at_id`,
 * exactamente lo que especifica AC-CLI-1 (`created_at DESC, id`).
 */
export async function readCustomers(
  db: DB,
  input: { filters: CustomerListFilters; cursor?: CustomerCursor; limit: number },
): Promise<{ items: CustomerListRow[]; nextCursor: CustomerCursor | null }> {
  const { where, params } = filterClause(input.filters);
  let clause = where;
  if (input.cursor) {
    params.push(input.cursor.createdAt, input.cursor.id);
    const createdAtParam = `$${params.length - 1}`;
    const idParam = `$${params.length}`;
    clause += `${where ? " AND" : " WHERE"} (u.created_at < ${createdAtParam}::timestamptz
      OR (u.created_at = ${createdAtParam}::timestamptz AND u.id > ${idParam}::uuid))`;
  }
  params.push(input.limit + 1);
  const result = await db.query<CustomerListRow>(
    `${CUSTOMER_SELECT}${clause}
     ORDER BY u.created_at DESC, u.id ASC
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

export async function countCustomers(db: DB, filters: CustomerListFilters): Promise<number> {
  const { where, params } = filterClause(filters);
  const result = await db.query<{ count: number }>(
    `SELECT count(*)::int AS count FROM users u${where}`,
    params,
  );
  return result.rows[0]?.count ?? 0;
}

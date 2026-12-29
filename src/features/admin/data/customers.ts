import "server-only";
import type { Pool, PoolClient } from "pg";
import { RESELLER_STATE_INVALID, USER_ACTION_NOT_ALLOWED, USER_NOT_FOUND } from "../../../lib/errors/codes";
import { BusinessError } from "../../../lib/errors/problem";
import { revokeAllSessions } from "../../../lib/session/revoke-all-sessions";
import type { AdminActor, MutationOutcome } from "./admin-mutation";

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
  walletBalanceUsd: string;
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
       COALESCE(s.spent_usd, 0)::numeric(14,2)::text AS "spentUsd",
       COALESCE(w.balance_usd, 0)::numeric(14,2)::text AS "walletBalanceUsd"
  FROM users u
  LEFT JOIN LATERAL (
       -- Estados con dinero real (AC-CLI-8); nunca pending_payment/expired/cancelled.
       SELECT sum(o.total) FILTER (WHERE o.currency = 'BOB') AS spent_bob,
              sum(o.total) FILTER (WHERE o.currency = 'USD') AS spent_usd
         FROM orders o
        WHERE o.user_id = u.id
          AND o.status IN ('paid', 'fulfilling', 'completed')
  ) s ON true
  LEFT JOIN wallets w ON w.user_id = u.id`;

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

/* --------------------------------------------------------------------------
 * Moderación (AC-CLI-3..7, spec §7.2). Corre dentro de la TX de `runAdminMutation`.
 * ------------------------------------------------------------------------ */

/** Único contenido permitido en `audit_log.before/after` (AC-CLI-7): nada de PII. */
export type CustomerAuditState = {
  role: string;
  status: string;
  reseller_authorized_at: string | null;
};

export type CustomerModerationDTO = {
  userId: string;
  role: string;
  status: string;
  resellerAuthorizedAt: string | null;
};

type LockedCustomer = CustomerModerationDTO & {
  deletedAt: string | null;
  anonymizedAt: string | null;
};

const MODERATION_COLUMNS = `id::text AS "userId", role, status,
       reseller_authorized_at::text AS "resellerAuthorizedAt"`;

/** `FOR UPDATE`: el estado evaluado por las guardas es el que se escribe (sin TOCTOU). */
async function lockCustomer(client: PoolClient, userId: string): Promise<LockedCustomer> {
  const result = await client.query<LockedCustomer>(
    `SELECT ${MODERATION_COLUMNS}, deleted_at::text AS "deletedAt", anonymized_at::text AS "anonymizedAt"
       FROM users WHERE id = $1 FOR UPDATE`,
    [userId],
  );
  const row = result.rows[0];
  if (!row) throw new BusinessError(USER_NOT_FOUND);
  return row;
}

function assertModerable(row: LockedCustomer, actor: AdminActor): void {
  if (row.userId === actor.userId || row.role === "admin" || row.deletedAt !== null || row.anonymizedAt !== null) {
    throw new BusinessError(USER_ACTION_NOT_ALLOWED);
  }
}

/** Guardas de moderación compartidas por las mutaciones admin sobre clientes. */
export async function lockModerableCustomer(
  client: PoolClient,
  userId: string,
  actor: AdminActor,
): Promise<void> {
  const row = await lockCustomer(client, userId);
  assertModerable(row, actor);
}

function auditState(row: { role: string; status: string; resellerAuthorizedAt: string | null }): CustomerAuditState {
  return { role: row.role, status: row.status, reseller_authorized_at: row.resellerAuthorizedAt };
}

function toDTO(row: { userId: string; role: string; status: string; resellerAuthorizedAt: string | null }): CustomerModerationDTO {
  return { userId: row.userId, role: row.role, status: row.status, resellerAuthorizedAt: row.resellerAuthorizedAt };
}

/**
 * Suspender/reactivar (AC-CLI-3/4). Suspender cierra TODAS las sesiones en la misma TX;
 * reactivar no restaura ninguna. Estado inesperado (`active→active`, `suspended→suspended`)
 * ⇒ `USER_ACTION_NOT_ALLOWED`.
 */
export async function setCustomerStatus(
  client: PoolClient,
  input: { userId: string; status: "active" | "suspended" },
  actor: AdminActor,
): Promise<MutationOutcome<CustomerModerationDTO>> {
  const before = await lockCustomer(client, input.userId);
  assertModerable(before, actor);
  if (before.status === input.status) throw new BusinessError(USER_ACTION_NOT_ALLOWED);

  const updated = await client.query<CustomerModerationDTO>(
    `UPDATE users SET status = $2, updated_at = now() WHERE id = $1 RETURNING ${MODERATION_COLUMNS}`,
    [input.userId, input.status],
  );
  const after = updated.rows[0];
  if (!after) throw new BusinessError(USER_NOT_FOUND);

  if (input.status === "suspended") await revokeAllSessions(input.userId, { client });
  return { entityId: input.userId, before: auditState(before), after: auditState(after), data: toDTO(after) };
}

/**
 * Autorizar/revocar revendedor (AC-CLI-5/6). Las guardas replican el `WHERE` del spec;
 * los constraints `ck_reseller_*` quedan como última red. Ambas direcciones cierran
 * sesiones (el rol viaja en la sesión) y el comando invalida `catalog:price`.
 */
export async function setCustomerReseller(
  client: PoolClient,
  input: { userId: string; reseller: boolean },
  actor: AdminActor,
): Promise<MutationOutcome<CustomerModerationDTO>> {
  const before = await lockCustomer(client, input.userId);
  assertModerable(before, actor);
  if (input.reseller) {
    if (before.role !== "customer" || before.status !== "active") throw new BusinessError(RESELLER_STATE_INVALID);
  } else if (before.role !== "reseller") {
    throw new BusinessError(RESELLER_STATE_INVALID);
  }

  const updated = await client.query<CustomerModerationDTO>(
    `UPDATE users SET role = $2,
                      reseller_authorized_by = $3,
                      reseller_authorized_at = CASE WHEN $2 = 'reseller' THEN now() ELSE NULL END,
                      updated_at = now()
      WHERE id = $1
      RETURNING ${MODERATION_COLUMNS}`,
    [input.userId, input.reseller ? "reseller" : "customer", input.reseller ? actor.userId : null],
  );
  const after = updated.rows[0];
  if (!after) throw new BusinessError(USER_NOT_FOUND);

  await revokeAllSessions(input.userId, { client });
  return { entityId: input.userId, before: auditState(before), after: auditState(after), data: toDTO(after) };
}

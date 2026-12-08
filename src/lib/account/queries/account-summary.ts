import "server-only";
import type { Queryable } from "../../db/queryable";
import type { AccountSettingsDTO, AccountSummaryDTO } from "../dto/types";

type SummaryRow = {
  full_name: string | null;
  email: string;
  email_verified_at: Date | string | null;
  balance: string;
  orders_count: string;
};

function isPresent(value: Date | string | null): boolean {
  return value != null;
}

/**
 * Resumen de `/cuenta` (AC-P1): una sola query con el usuario de la sesión.
 * Lanza si el usuario ya no existe para que el layout/guardo decida (nunca un
 * DTO inventado).
 */
export async function loadAccountSummary(
  db: Queryable,
  userId: string,
): Promise<AccountSummaryDTO | null> {
  const result = await db.query<SummaryRow>(
    `SELECT u.full_name,
            u.email::text AS email,
            u.email_verified_at,
            COALESCE(w.balance, 0)::text AS balance,
            (SELECT count(*) FROM orders o WHERE o.user_id = u.id) AS orders_count
       FROM users u
       LEFT JOIN wallets w ON w.user_id = u.id
      WHERE u.id = $1 AND u.deleted_at IS NULL`,
    [userId],
  );
  const row = result.rows[0];
  if (!row) return null;
  return {
    fullName: row.full_name,
    email: row.email,
    emailVerified: isPresent(row.email_verified_at),
    balance: row.balance,
    ordersCount: Number(row.orders_count),
  };
}

type SettingsRow = {
  full_name: string | null;
  email: string;
  phone: string | null;
  email_verified_at: Date | string | null;
};

/** Lectura de `/cuenta/ajustes` (AC-P9): correo solo lectura, sin rol ni estado. */
export async function loadAccountSettings(
  db: Queryable,
  userId: string,
): Promise<AccountSettingsDTO | null> {
  const result = await db.query<SettingsRow>(
    `SELECT full_name, email::text AS email, phone, email_verified_at
       FROM users
      WHERE id = $1 AND deleted_at IS NULL`,
    [userId],
  );
  const row = result.rows[0];
  if (!row) return null;
  return {
    fullName: row.full_name,
    email: row.email,
    phone: row.phone,
    emailVerified: row.email_verified_at != null,
  };
}

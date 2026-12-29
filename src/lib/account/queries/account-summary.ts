import "server-only";
import type { Queryable } from "../../db/queryable";
import type { AccountSettingsDTO, AccountSummaryDTO } from "../dto/types";

type SummaryRow = {
  full_name: string | null;
  email: string;
  email_verified_at: Date | string | null;
  balance_usd: string;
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
            COALESCE(w.balance_usd, 0)::text AS balance_usd,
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
    balanceUsd: row.balance_usd,
    ordersCount: Number(row.orders_count),
  };
}

type SettingsRow = {
  full_name: string | null;
  email: string;
  phone: string | null;
  email_verified_at: Date | string | null;
  has_password: boolean;
  google_linked: boolean;
};

/** Lectura de `/cuenta/ajustes` (AC-P9): correo solo lectura, sin rol ni estado. */
export async function loadAccountSettings(
  db: Queryable,
  userId: string,
): Promise<AccountSettingsDTO | null> {
  const result = await db.query<SettingsRow>(
    `SELECT u.full_name,
            u.email::text AS email,
            u.phone,
            u.email_verified_at,
            (u.password_hash IS NOT NULL) AS has_password,
            EXISTS (
              SELECT 1 FROM user_identities i
               WHERE i.user_id = u.id AND i.provider = 'google'
            ) AS google_linked
       FROM users u
      WHERE u.id = $1 AND u.deleted_at IS NULL`,
    [userId],
  );
  const row = result.rows[0];
  if (!row) return null;
  return {
    fullName: row.full_name,
    email: row.email,
    phone: row.phone,
    emailVerified: row.email_verified_at != null,
    hasPassword: row.has_password,
    googleLinked: row.google_linked,
  };
}

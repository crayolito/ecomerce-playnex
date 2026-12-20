import "server-only";
import type { Queryable } from "../../../lib/db/queryable";
import { isMichiAvatarPreset } from "../lib/user-avatar";

/** Perfil mínimo de la propia cuenta para respuestas del PATCH de perfil. */
export async function loadUserProfile(
  db: Queryable,
  userId: string,
): Promise<{ fullName: string | null; phone: string | null } | null> {
  const result = await db.query<{ full_name: string | null; phone: string | null }>(
    `SELECT full_name, phone
       FROM users
      WHERE id = $1 AND deleted_at IS NULL`,
    [userId],
  );
  const row = result.rows[0];
  if (!row) return null;
  return { fullName: row.full_name, phone: row.phone };
}

/** Lee `users.avatar` de la propia cuenta (`null` si no hay preset guardado). */
export async function loadUserAvatar(
  db: Queryable,
  userId: string,
): Promise<string | null> {
  const result = await db.query<{ avatar: string | null }>(
    `SELECT avatar
       FROM users
      WHERE id = $1 AND deleted_at IS NULL`,
    [userId],
  );
  return result.rows[0]?.avatar ?? null;
}

/**
 * Persiste el avatar de la propia cuenta. `null` vuelve al michi por defecto.
 * Solo acepta la allowlist de presets (el CHECK de la DB es el último cinturón).
 */
export async function updateUserAvatar(
  db: Queryable,
  userId: string,
  avatar: string | null,
): Promise<{ avatar: string | null } | null> {
  if (avatar !== null && !isMichiAvatarPreset(avatar)) {
    throw new Error("Avatar fuera de la allowlist de presets");
  }
  const result = await db.query<{ avatar: string | null }>(
    `UPDATE users
        SET avatar = $2,
            updated_at = now()
      WHERE id = $1 AND deleted_at IS NULL
      RETURNING avatar`,
    [userId, avatar],
  );
  return result.rows[0] ?? null;
}

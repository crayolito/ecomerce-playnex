import "server-only";
import type { Queryable } from "../../db/queryable";
import type { AccountSettingsDTO } from "../dto/types";

export type UpdateAccountProfileInput = {
  /** undefined = no tocar; string = reemplazar. */
  fullName?: string;
  /** undefined = no tocar; null = limpiar; string = reemplazar. */
  phone?: string | null;
};

/**
 * Escritura de `/cuenta/ajustes` (AC-P9, U12): allowlist de DOS campos.
 * `email`, `role` y `status` no tienen columna que tocar acá. El flag de
 * `phone` distingue "no enviado" de "limpiar" sin concatenar SQL.
 */
export async function updateAccountProfile(
  db: Queryable,
  userId: string,
  input: UpdateAccountProfileInput,
): Promise<Pick<AccountSettingsDTO, "fullName" | "phone"> | null> {
  const result = await db.query<{ full_name: string | null; phone: string | null }>(
    `UPDATE users
        SET full_name = COALESCE($2, full_name),
            phone = CASE WHEN $3::boolean THEN $4 ELSE phone END,
            updated_at = now()
      WHERE id = $1 AND deleted_at IS NULL
      RETURNING full_name, phone`,
    [userId, input.fullName ?? null, input.phone !== undefined, input.phone ?? null],
  );
  const row = result.rows[0];
  if (!row) return null;
  return { fullName: row.full_name, phone: row.phone };
}

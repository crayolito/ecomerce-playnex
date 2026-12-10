import "server-only";
import type { SessionDTO } from "../../../lib/session/types";
import { getPool } from "../../../lib/db/pool";

/** Email del comprador con sesión, solo para display del checkout (allowlist: `email`). */
export async function loadSessionEmail(
  session: SessionDTO | null,
): Promise<string | null> {
  if (session === null) return null;
  const result = await getPool().query<{ email: string }>(
    `SELECT email::text AS email FROM users WHERE id = $1 AND deleted_at IS NULL`,
    [session.userId],
  );
  return result.rows[0]?.email ?? null;
}

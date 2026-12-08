import "server-only";
import type { PoolClient } from "pg";
import { getPool } from "../db/pool";
import { systemClock, type Clock } from "./types";

/** Invariante: toda mutación futura de password DEBE llamar esta función. */
export async function revokeAllSessions(
  userId: string,
  opts?: { client?: PoolClient; clock?: Clock },
): Promise<number> {
  const now = (opts?.clock ?? systemClock).now().toISOString();
  const runner = opts?.client ?? getPool();
  const res = await runner.query(
    `UPDATE sessions SET revoked_at = $1 WHERE user_id = $2 AND revoked_at IS NULL`,
    [now, userId],
  );
  return res.rowCount ?? 0;
}

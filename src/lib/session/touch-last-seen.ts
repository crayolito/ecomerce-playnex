import "server-only";
import type { PoolClient } from "pg";
import { getPool } from "../db/pool";
import { SESSION_TOUCH_THROTTLE_MS, systemClock, type Clock } from "./types";

export async function touchLastSeen(
  sessionId: string,
  opts?: { client?: PoolClient; clock?: Clock },
): Promise<boolean> {
  const clock = opts?.clock ?? systemClock;
  const now = clock.now();
  const throttleBefore = new Date(now.getTime() - SESSION_TOUCH_THROTTLE_MS).toISOString();
  const runner = opts?.client ?? getPool();
  const res = await runner.query(
    `UPDATE sessions SET last_seen_at = $1
     WHERE id = $2 AND revoked_at IS NULL AND last_seen_at <= $3`,
    [now.toISOString(), sessionId, throttleBefore],
  );
  return (res.rowCount ?? 0) > 0;
}

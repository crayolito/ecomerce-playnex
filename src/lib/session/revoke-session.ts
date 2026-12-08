import "server-only";
import type { PoolClient } from "pg";
import { hashOpaqueToken } from "../tokens/opaque-token";
import { getPool } from "../db/pool";
import { systemClock, type Clock } from "./types";

export async function revokeSession(opts: {
  plaintext?: string; sessionId?: string; client?: PoolClient; clock?: Clock;
}): Promise<number> {
  const now = (opts.clock ?? systemClock).now().toISOString();
  const runner = opts.client ?? getPool();
  if (opts.sessionId) {
    const res = await runner.query(
      `UPDATE sessions SET revoked_at = $1 WHERE id = $2 AND revoked_at IS NULL`,
      [now, opts.sessionId],
    );
    return res.rowCount ?? 0;
  }
  if (opts.plaintext) {
    const hash = hashOpaqueToken(opts.plaintext);
    const res = await runner.query(
      `UPDATE sessions SET revoked_at = $1 WHERE token_hash = $2 AND revoked_at IS NULL`,
      [now, hash],
    );
    return res.rowCount ?? 0;
  }
  return 0;
}

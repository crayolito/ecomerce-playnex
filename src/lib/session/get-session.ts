import "server-only";
import type { Pool, PoolClient } from "pg";
import { hashOpaqueToken } from "../tokens/opaque-token";
import { getPool } from "../db/pool";
import { readSessionCookie } from "./cookie";
import { touchLastSeen } from "./touch-last-seen";
import { evaluateSessionRow, type SessionRow } from "./session-policy";
import { systemClock, type Clock, type SessionDTO } from "./types";

export { evaluateSessionRow } from "./session-policy";
export type { SessionRow } from "./session-policy";

export type GetSessionDeps = {
  plaintext?: string | null; pool?: Pool; clock?: Clock; touch?: boolean;
};

export type SessionContext = {
  session: SessionDTO;
  sessionId: string;
};

async function loadSessionRow(runner: Pool | PoolClient, tokenHash: Buffer): Promise<SessionRow | null> {
  const res = await runner.query<SessionRow>(
    `SELECT s.id, s.expires_at, s.last_seen_at, s.revoked_at,
            u.id AS user_id, u.role, u.status, u.deleted_at,
            u.reseller_authorized_by, u.reseller_authorized_at
     FROM sessions s JOIN users u ON u.id = s.user_id
     WHERE s.token_hash = $1 LIMIT 1`,
    [tokenHash],
  );
  return res.rows[0] ?? null;
}

export async function getSessionContext(
  deps: GetSessionDeps = {},
): Promise<SessionContext | null> {
  const clock = deps.clock ?? systemClock;
  const plaintext = deps.plaintext !== undefined ? deps.plaintext : await readSessionCookie();
  if (!plaintext) return null;
  const hash = hashOpaqueToken(plaintext);
  const pool = deps.pool ?? getPool();
  const evaluated = evaluateSessionRow(await loadSessionRow(pool, hash), clock);
  if (!evaluated) return null;
  if (deps.touch !== false) {
    try { await touchLastSeen(evaluated.sessionId, { clock }); } catch { /* no invalida */ }
  }
  return { session: evaluated.session, sessionId: evaluated.sessionId };
}

export async function getSession(deps: GetSessionDeps = {}): Promise<SessionDTO | null> {
  const context = await getSessionContext(deps);
  return context?.session ?? null;
}

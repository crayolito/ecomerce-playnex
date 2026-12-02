import "server-only";
import type { PoolClient } from "pg";
import { generateOpaqueToken } from "../tokens/opaque-token";
import { getPool } from "../db/pool";
import { SESSION_ABSOLUTE_TTL_MS, systemClock, type Clock, type SessionDTO, type SessionRole } from "./types";

export type CreateSessionResult = { sessionId: string; plaintext: string; expiresAt: Date; session: SessionDTO };

export async function createSession(input: {
  userId: string; role: SessionRole; client?: PoolClient; clock?: Clock;
}): Promise<CreateSessionResult> {
  const clock = input.clock ?? systemClock;
  const now = clock.now();
  const expiresAt = new Date(now.getTime() + SESSION_ABSOLUTE_TTL_MS);
  const { plaintext, hash } = generateOpaqueToken();
  const runner = input.client ?? getPool();
  const res = await runner.query<{ id: string }>(
    `INSERT INTO sessions (user_id, token_hash, created_at, expires_at, last_seen_at)
     VALUES ($1, $2, $3, $4, $3) RETURNING id`,
    [input.userId, hash, now.toISOString(), expiresAt.toISOString()],
  );
  const sessionId = res.rows[0]?.id;
  if (!sessionId) throw new Error("createSession: INSERT sin id");
  return { sessionId, plaintext, expiresAt, session: { userId: input.userId, role: input.role } };
}

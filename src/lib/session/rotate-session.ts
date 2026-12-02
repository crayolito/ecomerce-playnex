import "server-only";
import type { PoolClient } from "pg";
import { createSession, type CreateSessionResult } from "./create-session";
import { revokeSession } from "./revoke-session";
import type { Clock, SessionRole } from "./types";
import { buildSessionCookieOptions, type SessionCookieFlags } from "./cookie-options";
import { ROTATION_ORDER, assertRotationOrder } from "./rotation-order";

export { ROTATION_ORDER, assertRotationOrder };

export type RotateSessionCommitted = { created: CreateSessionResult; setCookie: SessionCookieFlags };

/** AC-S4.14: commit BD ANTES de set-cookie. */
export async function rotateSessionInTransaction(input: {
  userId: string; role: SessionRole; existingToken?: string | null; client: PoolClient; clock?: Clock;
}): Promise<RotateSessionCommitted> {
  if (input.existingToken) {
    await revokeSession({ plaintext: input.existingToken, client: input.client, clock: input.clock });
  }
  const created = await createSession({
    userId: input.userId, role: input.role, client: input.client, clock: input.clock,
  });
  return { created, setCookie: buildSessionCookieOptions(created.plaintext) };
}

import "server-only";
import type { PoolClient } from "pg";
import { generateOpaqueToken } from "../../tokens/opaque-token";
import { systemClock, type Clock } from "../../session/types";
import { expiresAtFor, type UserTokenPurpose } from "./user-token-policy";

export type IssueUserTokenInput = {
  userId: string;
  purpose: UserTokenPurpose;
  /** El caller abre la TX: la invalidación previa y el INSERT son atómicos. */
  client: PoolClient;
  clock?: Clock;
};

export type IssueUserTokenResult =
  | { ok: true; tokenId: string; plaintext: string; expiresAt: Date }
  | { ok: false; code: "ACCOUNT_NOT_ELIGIBLE" };

type UserRow = {
  status: string;
  deleted_at: Date | string | null;
  anonymized_at: Date | string | null;
};

/**
 * Emite un token para `(user, purpose)`: invalida el vigente previo y inserta
 * el nuevo en la misma TX (AC-T2). `FOR UPDATE` serializa emisiones del mismo
 * usuario; el índice parcial `uq_user_tokens_one_pending` es la red de seguridad.
 */
export async function issueUserToken(
  input: IssueUserTokenInput,
): Promise<IssueUserTokenResult> {
  const now = (input.clock ?? systemClock).now();
  const lock = await input.client.query<UserRow>(
    `SELECT status, deleted_at, anonymized_at FROM users WHERE id = $1 FOR UPDATE`,
    [input.userId],
  );
  const user = lock.rows[0];
  if (
    !user ||
    user.status !== "active" ||
    user.deleted_at != null ||
    user.anonymized_at != null
  ) {
    return { ok: false, code: "ACCOUNT_NOT_ELIGIBLE" };
  }

  await input.client.query(
    `UPDATE user_tokens
        SET invalidated_at = $1
      WHERE user_id = $2
        AND purpose = $3
        AND consumed_at IS NULL
        AND invalidated_at IS NULL`,
    [now.toISOString(), input.userId, input.purpose],
  );

  const { plaintext, hash } = generateOpaqueToken();
  const expiresAt = expiresAtFor(input.purpose, now);
  const inserted = await input.client.query<{ id: string }>(
    `INSERT INTO user_tokens (user_id, purpose, token_hash, expires_at, created_at)
     VALUES ($1, $2, $3, $4, $5)
     RETURNING id`,
    [input.userId, input.purpose, hash, expiresAt.toISOString(), now.toISOString()],
  );
  const tokenId = inserted.rows[0]?.id;
  if (!tokenId) throw new Error("issueUserToken: INSERT sin id");
  return { ok: true, tokenId, plaintext, expiresAt };
}

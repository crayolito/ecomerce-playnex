import "server-only";
import type { PoolClient } from "pg";
import { hashOpaqueToken } from "../../tokens/opaque-token";
import { systemClock, type Clock } from "../../session/types";
import type { UserTokenPurpose } from "./user-token-policy";

export type ConsumeUserTokenInput = {
  plaintext: string;
  purpose: UserTokenPurpose;
  /** El caller abre la TX: el consumo y el resto del caso de uso son atómicos. */
  client: PoolClient;
  clock?: Clock;
};

export type ConsumeUserTokenResult =
  | { ok: true; userId: string; tokenId: string }
  | { ok: false; code: "TOKEN_INVALID" };

/**
 * Consumo atómico (AC-T3): un solo UPDATE condicionado por propósito,
 * no-consumido, no-invalidado y no-vencido. 0 filas ⇒ `TOKEN_INVALID` para
 * inexistente/vencido/usado/invalidado (mismo código, sin distinguir).
 */
export async function consumeUserToken(
  input: ConsumeUserTokenInput,
): Promise<ConsumeUserTokenResult> {
  const now = (input.clock ?? systemClock).now().toISOString();
  const hash = hashOpaqueToken(input.plaintext);
  const result = await input.client.query<{ id: string; user_id: string }>(
    `UPDATE user_tokens
        SET consumed_at = $1
      WHERE token_hash = $2
        AND purpose = $3
        AND consumed_at IS NULL
        AND invalidated_at IS NULL
        AND expires_at > $1
      RETURNING id, user_id`,
    [now, hash, input.purpose],
  );
  const row = result.rows[0];
  if (!row) return { ok: false, code: "TOKEN_INVALID" };
  return { ok: true, userId: row.user_id, tokenId: row.id };
}

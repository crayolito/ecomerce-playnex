import "server-only";
import { createHash } from "node:crypto";
import { IDEMPOTENCY_CONFLICT } from "../../../lib/errors/codes";
import { BusinessError } from "../../../lib/errors/problem";
import type { Queryable } from "../../product-detail/lib/price-fx";

export const CREATE_ORDER_IDEMPOTENCY_SCOPE = "checkout.create_order";
/** 24h en ms (literal para no dejar aritmética equivalente a mutación). */
export const IDEMPOTENCY_TTL_MS = 86_400_000;

export function hashIdempotencyRequest(payload: unknown): Buffer {
  return createHash("sha256")
    .update(JSON.stringify(payload), "utf8")
    .digest();
}

export type StoredIdempotency = {
  response: unknown;
  requestHash: Buffer;
};

export async function lookupIdempotencyKey(input: {
  db: Queryable;
  scope: string;
  key: string;
}): Promise<StoredIdempotency | null> {
  const result = await input.db.query<{
    request_hash: Buffer;
    response: unknown;
  }>(
    `SELECT request_hash, response
     FROM idempotency_keys
     WHERE scope = $1 AND key = $2 AND expires_at > now()`,
    [input.scope, input.key],
  );
  const row = result.rows[0];
  if (!row) return null;
  return { response: row.response, requestHash: row.request_hash };
}

export async function saveIdempotencyKey(input: {
  db: Queryable;
  scope: string;
  key: string;
  requestHash: Buffer;
  response: unknown;
  now?: Date;
}): Promise<void> {
  const now = input.now !== undefined ? input.now : new Date();
  const expiresAt = new Date(now.getTime() + IDEMPOTENCY_TTL_MS);
  await input.db.query(
    `INSERT INTO idempotency_keys (scope, key, request_hash, response, created_at, expires_at)
     VALUES ($1, $2, $3, $4::jsonb, $5, $6)
     ON CONFLICT (scope, key) DO NOTHING`,
    [
      input.scope,
      input.key,
      input.requestHash,
      JSON.stringify(input.response),
      now.toISOString(),
      expiresAt.toISOString(),
    ],
  );
}

export function assertSameIdempotencyRequest(
  stored: Buffer,
  incoming: Buffer,
): void {
  // Buffer.equals ya corta en distinto length; no duplicar el check (mutante equivalente).
  if (!stored.equals(incoming)) {
    throw new BusinessError(IDEMPOTENCY_CONFLICT);
  }
}

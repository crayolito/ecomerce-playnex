import "server-only";
import type { Queryable } from "../../product-detail/lib/price-fx";

/** Fingerprints de dispositivo por usuario (hash SHA-256; sin UA ni país). */

export async function countUsersByFingerprint(
  db: Queryable,
  fingerprintHash: string,
): Promise<number> {
  const result = await db.query<{ n: number }>(
    `SELECT count(DISTINCT user_id)::int AS n
     FROM user_device_fingerprints
     WHERE fingerprint_hash = $1`,
    [fingerprintHash],
  );
  return result.rows[0]?.n ?? 0;
}

export async function userHasFingerprint(
  db: Queryable,
  input: { userId: string; fingerprintHash: string },
): Promise<boolean> {
  const result = await db.query(
    `SELECT 1 FROM user_device_fingerprints
     WHERE user_id = $1 AND fingerprint_hash = $2
     LIMIT 1`,
    [input.userId, input.fingerprintHash],
  );
  return (result.rowCount ?? 0) > 0;
}

export async function upsertUserFingerprint(
  db: Queryable,
  input: { userId: string; fingerprintHash: string },
): Promise<void> {
  await db.query(
    `INSERT INTO user_device_fingerprints (user_id, fingerprint_hash)
     VALUES ($1, $2)
     ON CONFLICT (user_id, fingerprint_hash)
     DO UPDATE SET last_seen_at = now()`,
    [input.userId, input.fingerprintHash],
  );
}

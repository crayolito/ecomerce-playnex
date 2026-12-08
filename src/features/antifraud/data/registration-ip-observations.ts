import "server-only";
import type { Queryable } from "../../product-detail/lib/price-fx";

/** Observaciones operativas de IP en registro (base del tope multi-cuenta). */

export async function countRegistrationsByIpSince(
  db: Queryable,
  ip: string,
  since: Date,
): Promise<number> {
  const result = await db.query<{ n: number }>(
    `SELECT count(*)::int AS n
     FROM registration_ip_observations
     WHERE ip = $1::inet AND created_at >= $2::timestamptz`,
    [ip, since.toISOString()],
  );
  return result.rows[0]?.n ?? 0;
}

/** La observación exige `user_id`: se registra después de crear la cuenta. */
export async function recordRegistrationIp(
  db: Queryable,
  input: { userId: string; ip: string },
): Promise<void> {
  await db.query(
    `INSERT INTO registration_ip_observations (user_id, ip) VALUES ($1, $2::inet)`,
    [input.userId, input.ip],
  );
}

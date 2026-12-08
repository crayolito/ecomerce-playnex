import type { PoolClient } from "pg";

/** Namespace propio del tick de Entrega (≠ Antifraude 4242001; Pagos no toma lock). */
export const FULFILLMENT_TICK_LOCK_KEY = 4245001;

export async function tryAcquireFulfillmentTickLock(
  client: PoolClient,
): Promise<boolean> {
  const result = await client.query<{ got: boolean }>(
    `SELECT pg_try_advisory_lock($1) AS got`,
    [FULFILLMENT_TICK_LOCK_KEY],
  );
  return result.rows[0]?.got === true;
}

export async function releaseFulfillmentTickLock(client: PoolClient): Promise<void> {
  try {
    await client.query(`SELECT pg_advisory_unlock($1)`, [FULFILLMENT_TICK_LOCK_KEY]);
  } catch {
    /* el lock muere con la sesión */
  }
}

import type { PoolClient } from "pg";
import { releaseAdvisoryLock, tryAcquireAdvisoryLock } from "../../../lib/db/advisory-lock";

/** Namespace propio del tick de Entrega (≠ Antifraude 4242001; Pagos no toma lock). */
export const FULFILLMENT_TICK_LOCK_KEY = 4245001;

export async function tryAcquireFulfillmentTickLock(
  client: PoolClient,
): Promise<boolean> {
  return tryAcquireAdvisoryLock(client, FULFILLMENT_TICK_LOCK_KEY);
}

export async function releaseFulfillmentTickLock(client: PoolClient): Promise<void> {
  try {
    await releaseAdvisoryLock(client, FULFILLMENT_TICK_LOCK_KEY);
  } catch {
    /* el lock muere con la sesión */
  }
}

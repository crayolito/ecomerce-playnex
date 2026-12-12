import type { PoolClient } from "pg";

/**
 * Advisory lock de sesión (namespace `424_<slot>_001`). El lock vive en la
 * conexión: se toma y se libera sobre el **mismo** `PoolClient`, fuera de una
 * transacción (si muriera la sesión, Postgres lo suelta solo).
 *
 * Helper único del scheduler de ticks (AC-OPS12): los ticks que necesitan un
 * lock nuevo lo usan desde acá en vez de repetir el SQL.
 */
export async function tryAcquireAdvisoryLock(client: PoolClient, key: number): Promise<boolean> {
  const result = await client.query<{ got: boolean }>(
    `SELECT pg_try_advisory_lock($1) AS got`,
    [key],
  );
  return result.rows[0]?.got === true;
}

/** Libera el lock de sesión. No lanza si la sesión ya no lo tiene. */
export async function releaseAdvisoryLock(client: PoolClient, key: number): Promise<boolean> {
  const result = await client.query<{ released: boolean }>(
    `SELECT pg_advisory_unlock($1) AS released`,
    [key],
  );
  return result.rows[0]?.released === true;
}

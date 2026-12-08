import "server-only";

import type { PoolClient } from "pg";
import { getPool } from "./pool";

export async function withTransaction<T>(fn: (client: PoolClient) => Promise<T>): Promise<T> {
  const pool = getPool();
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const result = await fn(client);
    await client.query("COMMIT");
    return result;
  } catch (err) {
    try { await client.query("ROLLBACK"); } catch { /* original manda */ }
    throw err;
  } finally {
    client.release();
  }
}

import type { Pool, PoolClient } from "pg";

/**
 * Envuelve el pool de tests en una transacción externa con rollback garantizado.
 * Los `BEGIN`/`COMMIT`/`ROLLBACK` de los casos de uso se traducen a savepoints,
 * conservando la semántica de rollback por caso sin dejar filas persistidas.
 */
export async function withSavepointPool<T>(
  pool: Pool,
  fn: (dbPool: Pick<Pool, "connect" | "query">, client: PoolClient) => Promise<T>,
): Promise<T> {
  const client = await pool.connect();
  await client.query("BEGIN");
  const stack: string[] = [];
  let seq = 0;
  const wrappedClient = {
    query: async (text: string, values?: unknown[]) => {
      const sql = text.trim();
      if (/^BEGIN$/i.test(sql)) {
        const name = `test_sp_${++seq}`;
        stack.push(name);
        await client.query(`SAVEPOINT ${name}`);
        return { rows: [] };
      }
      if (/^COMMIT$/i.test(sql)) {
        const name = stack.pop();
        if (name) await client.query(`RELEASE SAVEPOINT ${name}`);
        return { rows: [] };
      }
      if (/^ROLLBACK$/i.test(sql)) {
        const name = stack.pop();
        if (name) {
          await client.query(`ROLLBACK TO SAVEPOINT ${name}`);
          await client.query(`RELEASE SAVEPOINT ${name}`);
        }
        return { rows: [] };
      }
      return client.query(text, values as never);
    },
    release: () => undefined,
  };
  const adapter = {
    query: (text: string, values?: unknown[]) => client.query(text, values as never),
    connect: async () => wrappedClient,
  } as unknown as Pick<Pool, "connect" | "query">;
  try {
    return await fn(adapter, client);
  } finally {
    try {
      await client.query("ROLLBACK");
    } finally {
      client.release();
    }
  }
}

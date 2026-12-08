import type { PoolClient } from "pg";

/** Acceso parametrizado compartido (Pool o PoolClient). */
export type Queryable = { query: PoolClient["query"] };

export function rowsAffected(result: { rowCount: number | null }): number {
  return result.rowCount ?? 0;
}

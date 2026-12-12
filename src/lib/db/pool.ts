import "server-only";

import { Pool, type PoolConfig } from "pg";
import {
  assertRuntimeDatabaseUrl,
  resolveAppDatabaseUrl,
  type EnvLike,
} from "./dsn-guards";

export const POOL_MAX = 5;
export const POOL_CONNECTION_TIMEOUT_MS = 5000;
export const POOL_IDLE_TIMEOUT_MS = 30000;
export const STATEMENT_TIMEOUT_MS = 15_000;

let cachedPool: Pool | null = null;

export type PoolCtor = new (config: PoolConfig) => Pool;

export function buildAppPoolConfig(connectionString: string, env: EnvLike = process.env): PoolConfig {
  assertRuntimeDatabaseUrl(connectionString, env);
  return {
    connectionString,
    max: POOL_MAX,
    connectionTimeoutMillis: POOL_CONNECTION_TIMEOUT_MS,
    idleTimeoutMillis: POOL_IDLE_TIMEOUT_MS,
    options: `-c statement_timeout=${STATEMENT_TIMEOUT_MS}`,
  };
}

export function getPool(env: EnvLike = process.env, PoolCtor: PoolCtor = Pool): Pool {
  if (cachedPool) return cachedPool;
  const url = resolveAppDatabaseUrl(env);
  cachedPool = new PoolCtor(buildAppPoolConfig(url, env));
  return cachedPool;
}

export function __resetPoolForTests(): void {
  cachedPool = null;
}

/**
 * Cierra el pool cacheado y lo olvida. Solo para tests de handler: el pool de
 * app no se cierra en runtime y deja handles abiertos que retrasan la salida.
 */
export async function __endPoolForTests(): Promise<void> {
  const pool = cachedPool;
  cachedPool = null;
  if (pool) await pool.end();
}

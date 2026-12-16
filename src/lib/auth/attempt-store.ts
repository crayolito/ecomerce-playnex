import "server-only";
import { createHash } from "node:crypto";

/**
 * Almacén genérico y persistente de intentos fallidos de autenticación (S4).
 *
 * `auth_attempt_failures` guarda filas inmutables por fallo; no se persiste PII:
 * solo `scope`, `sha256(scope || '\0' || identificador normalizado)` y `failed_at`.
 * La política (`maxAttempts`, `windowMs`) la define cada llamador (reauth, login).
 */

export type AttemptDb = {
  query(text: string, values?: unknown[]): Promise<{ rows: unknown[] }>;
};

export type AttemptPolicy = {
  maxAttempts: number;
  windowMs: number;
};

export type AttemptLockState = {
  locked: boolean;
  retryAfterSec: number;
};

export type AttemptFailureResult = AttemptLockState & {
  attempts: number;
};

export type AttemptKeyInput = {
  scope: string;
  keyHash: Buffer;
  now: Date;
  policy: AttemptPolicy;
};

export type AttemptStore = {
  checkLocked(input: AttemptKeyInput): Promise<AttemptLockState>;
  recordFailure(input: AttemptKeyInput): Promise<AttemptFailureResult>;
};

export function hashAttemptKey(scope: string, identifier: string): Buffer {
  return createHash("sha256")
    .update(scope, "utf8")
    .update("\0", "utf8")
    .update(identifier.normalize("NFKC").trim(), "utf8")
    .digest();
}

type AttemptPoolClient = AttemptDb & { release(): void };
type AttemptPool = AttemptDb & { connect(): Promise<AttemptPoolClient> };

function isAttemptPool(db: AttemptDb): db is AttemptPool {
  if (!("connect" in db)) return false;
  if ("release" in db) return false;
  return typeof db.connect === "function";
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function asDate(value: unknown): Date | null {
  if (value instanceof Date) return value;
  if (typeof value === "string") {
    const parsed = new Date(value);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  }
  return null;
}

type WindowStats = { attempts: number; oldestMs: number | null };

function parseWindowStats(rows: unknown[]): WindowStats {
  const row = rows[0];
  if (!isRecord(row)) return { attempts: 0, oldestMs: null };
  const rawAttempts = row.attempts;
  const attempts =
    typeof rawAttempts === "number"
      ? rawAttempts
      : Number(rawAttempts ?? 0);
  const oldest = asDate(row.oldest);
  return {
    attempts: Number.isFinite(attempts) ? attempts : 0,
    oldestMs: oldest ? oldest.getTime() : null,
  };
}

function lockState(
  attempts: number,
  oldestMs: number | null,
  now: Date,
  policy: AttemptPolicy,
): AttemptLockState {
  if (attempts < policy.maxAttempts) {
    return { locked: false, retryAfterSec: 0 };
  }
  const nowMs = now.getTime();
  const oldest = oldestMs ?? nowMs;
  const retryAfterSec = Math.max(
    1,
    Math.ceil((oldest + policy.windowMs - nowMs) / 1000),
  );
  return { locked: true, retryAfterSec };
}

const WINDOW_STATS_SQL = `
  SELECT count(*)::int AS attempts, min(failed_at) AS oldest
    FROM auth_attempt_failures
   WHERE scope = $1 AND key_hash = $2
     AND failed_at > $3::timestamptz - ($4::double precision * interval '1 millisecond')
`;

async function withAttemptKeyLock<T>(
  db: AttemptDb,
  scope: string,
  keyHash: Buffer,
  work: (queryable: AttemptDb) => Promise<T>,
): Promise<T> {
  const runLocked = async (queryable: AttemptDb): Promise<T> => {
    await queryable.query(
      `SELECT pg_advisory_xact_lock(hashtext($1), hashtext($2))`,
      [`playnex:auth_attempt:${scope}`, keyHash.toString("hex")],
    );
    return work(queryable);
  };

  if (isAttemptPool(db)) {
    const client = await db.connect();
    try {
      await client.query("BEGIN");
      const result = await runLocked(client);
      await client.query("COMMIT");
      return result;
    } catch (error) {
      try {
        await client.query("ROLLBACK");
      } catch {
        /* la sesión ya quedó inutilizable: el error original manda */
      }
      throw error;
    } finally {
      client.release();
    }
  }

  // Cliente ya abierto (tests dentro de una transacción): el lock xact queda
  // atado a esa transacción; la escritura sigue siendo atómica por fila.
  return runLocked(db);
}

export class PostgresAttemptStore implements AttemptStore {
  private readonly db: AttemptDb;

  constructor(db: AttemptDb) {
    this.db = db;
  }

  async checkLocked(input: AttemptKeyInput): Promise<AttemptLockState> {
    const result = await this.db.query(WINDOW_STATS_SQL, [
      input.scope,
      input.keyHash,
      input.now.toISOString(),
      input.policy.windowMs,
    ]);
    const stats = parseWindowStats(result.rows);
    return lockState(stats.attempts, stats.oldestMs, input.now, input.policy);
  }

  async recordFailure(input: AttemptKeyInput): Promise<AttemptFailureResult> {
    return withAttemptKeyLock(
      this.db,
      input.scope,
      input.keyHash,
      async (queryable) => {
        await queryable.query(
          `INSERT INTO auth_attempt_failures (scope, key_hash, failed_at)
           VALUES ($1, $2, $3::timestamptz)`,
          [input.scope, input.keyHash, input.now.toISOString()],
        );
        const result = await queryable.query(WINDOW_STATS_SQL, [
          input.scope,
          input.keyHash,
          input.now.toISOString(),
          input.policy.windowMs,
        ]);
        const stats = parseWindowStats(result.rows);
        const lock = lockState(
          stats.attempts,
          stats.oldestMs,
          input.now,
          input.policy,
        );
        return {
          locked: lock.locked,
          retryAfterSec: lock.retryAfterSec,
          attempts: stats.attempts,
        };
      },
    );
  }
}

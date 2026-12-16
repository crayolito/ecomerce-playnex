import "server-only";
import { randomUUID } from "node:crypto";
import {
  REAUTH_EXPIRED,
  REAUTH_REQUIRED,
  VALIDATION_FAILED,
} from "../errors/codes";
import { BusinessError } from "../errors/problem";
import {
  PostgresAttemptStore,
  hashAttemptKey,
} from "./attempt-store";

/**
 * Re-autenticación fresca para mutaciones de configuración de pagos
 * (specs/pagos-config-admin, AC-PC-08/09/10/11/23/25).
 */
export const REAUTH_TTL_MS = 300_000;
export const REAUTH_MAX_ATTEMPTS = 5;
export const REAUTH_WINDOW_MS = 15 * 60_000;
export const REAUTH_ACTION_LIMIT = 10;

export const REAUTH_SCOPES = [
  "payment_credential:write",
  "payment_qr:upload",
  "payment_qr:publish",
  "payment_qr:rollback",
] as const;

export type ReauthScope = (typeof REAUTH_SCOPES)[number];

export function isReauthScope(value: unknown): value is ReauthScope {
  return (
    typeof value === "string" &&
    (REAUTH_SCOPES as readonly string[]).includes(value)
  );
}

export type ReauthDb = {
  query(text: string, values?: unknown[]): Promise<{ rows: unknown[] }>;
};

export type IssueReauthProofInput = {
  userId: string;
  sessionId: string;
  scope: ReauthScope;
  now: Date;
  ttlMs?: number;
};

export type IssuedReauthProof = {
  proofId: string;
  expiresAt: string;
  scope: ReauthScope;
};

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isUuidLike(value: unknown): value is string {
  return typeof value === "string" && UUID_RE.test(value);
}

function asDate(value: unknown): Date | null {
  if (value instanceof Date) return value;
  if (typeof value === "string") {
    const parsed = new Date(value);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  }
  return null;
}

export async function issueReauthProof(
  db: ReauthDb,
  input: IssueReauthProofInput,
): Promise<IssuedReauthProof> {
  if (!isReauthScope(input.scope)) {
    throw new BusinessError(VALIDATION_FAILED);
  }
  const requestedTtl = input.ttlMs ?? REAUTH_TTL_MS;
  const ttlMs = Math.min(
    REAUTH_TTL_MS,
    Math.max(1, Number.isFinite(requestedTtl) ? Math.floor(requestedTtl) : REAUTH_TTL_MS),
  );
  const createdAt = input.now;
  const expiresAt = new Date(createdAt.getTime() + ttlMs);
  const result = await db.query(
    `INSERT INTO admin_reauth_proofs (user_id, session_id, scope, created_at, expires_at)
     VALUES ($1, $2, $3, $4, $5)
     RETURNING id, expires_at`,
    [
      input.userId,
      input.sessionId,
      input.scope,
      createdAt.toISOString(),
      expiresAt.toISOString(),
    ],
  );
  const row = result.rows[0];
  if (typeof row !== "object" || row === null || !("id" in row)) {
    throw new BusinessError(REAUTH_REQUIRED);
  }
  const id = row.id;
  if (typeof id !== "string") throw new BusinessError(REAUTH_REQUIRED);
  const returnedExpires = "expires_at" in row ? asDate(row.expires_at) : null;
  return {
    proofId: id,
    expiresAt: (returnedExpires ?? expiresAt).toISOString(),
    scope: input.scope,
  };
}

export type ConsumeReauthProofInput = {
  proofId: string;
  userId: string;
  sessionId: string;
  scope: ReauthScope;
  now: Date;
};

export async function consumeReauthProof(
  db: ReauthDb,
  input: ConsumeReauthProofInput,
): Promise<{ ok: true; proofId: string }> {
  if (!isReauthScope(input.scope)) {
    throw new BusinessError(VALIDATION_FAILED);
  }
  if (!isUuidLike(input.proofId)) {
    throw new BusinessError(REAUTH_REQUIRED);
  }
  const nowIso = input.now.toISOString();
  const updated = await db.query(
    `UPDATE admin_reauth_proofs
        SET consumed_at = $1
      WHERE id = $2 AND user_id = $3 AND session_id = $4 AND scope = $5
        AND consumed_at IS NULL AND expires_at > $1 AND created_at <= $1
      RETURNING id`,
    [nowIso, input.proofId, input.userId, input.sessionId, input.scope],
  );
  if (updated.rows.length === 1) {
    return { ok: true, proofId: input.proofId };
  }

  // Diagnóstico acotado al mismo usuario/sesión/scope: no filtra proofs ajenos.
  const diagnostic = await db.query(
    `SELECT id
       FROM admin_reauth_proofs
      WHERE id = $1 AND user_id = $2 AND session_id = $3 AND scope = $4
      LIMIT 1`,
    [input.proofId, input.userId, input.sessionId, input.scope],
  );
  if (diagnostic.rows.length === 1) {
    throw new BusinessError(REAUTH_EXPIRED);
  }
  throw new BusinessError(REAUTH_REQUIRED);
}

/** E4: contador/bloqueo de intentos detrás de interfaz reemplazable. */
export type ReauthLockState = { locked: boolean; retryAfterSec: number };

export type ReauthFailureResult = {
  locked: boolean;
  retryAfterSec: number;
  attempts: number;
};

export type ReauthAttemptStore = {
  checkLocked(key: string, now: Date): Promise<ReauthLockState>;
  recordFailure(key: string, now: Date): Promise<ReauthFailureResult>;
};

export function reauthAttemptKey(userId: string, sessionId: string): string {
  return `${userId}:${sessionId}`;
}

export class InMemoryReauthAttemptStore implements ReauthAttemptStore {
  private readonly failures = new Map<string, number[]>();

  private prune(key: string, nowMs: number): number[] {
    const existing = this.failures.get(key) ?? [];
    const fresh = existing.filter((ts) => nowMs - ts < REAUTH_WINDOW_MS);
    if (fresh.length === 0) this.failures.delete(key);
    else this.failures.set(key, fresh);
    return fresh;
  }

  private lockFrom(list: number[], nowMs: number): ReauthLockState {
    if (list.length < REAUTH_MAX_ATTEMPTS) {
      return { locked: false, retryAfterSec: 0 };
    }
    const oldest = list[0] ?? nowMs;
    const retryAfterSec = Math.max(
      1,
      Math.ceil((oldest + REAUTH_WINDOW_MS - nowMs) / 1000),
    );
    return { locked: true, retryAfterSec };
  }

  async checkLocked(key: string, now: Date): Promise<ReauthLockState> {
    const nowMs = now.getTime();
    const fresh = this.prune(key, nowMs);
    return this.lockFrom(fresh, nowMs);
  }

  async recordFailure(key: string, now: Date): Promise<ReauthFailureResult> {
    const nowMs = now.getTime();
    const fresh = this.prune(key, nowMs);
    fresh.push(nowMs);
    fresh.sort((a, b) => a - b);
    this.failures.set(key, fresh);
    const lock = this.lockFrom(fresh, nowMs);
    return {
      locked: lock.locked,
      retryAfterSec: lock.retryAfterSec,
      attempts: fresh.length,
    };
  }
}

const REAUTH_ATTEMPT_SCOPE = "reauth";
const REAUTH_ATTEMPT_POLICY = {
  maxAttempts: REAUTH_MAX_ATTEMPTS,
  windowMs: REAUTH_WINDOW_MS,
};

/** Store de producción: persiste fallos en `auth_attempt_failures` (S4). */
export function createPostgresReauthAttemptStore(
  db: ReauthDb,
): ReauthAttemptStore {
  const store = new PostgresAttemptStore(db);
  return {
    checkLocked: (key, now) =>
      store.checkLocked({
        scope: REAUTH_ATTEMPT_SCOPE,
        keyHash: hashAttemptKey(REAUTH_ATTEMPT_SCOPE, key),
        now,
        policy: REAUTH_ATTEMPT_POLICY,
      }),
    recordFailure: (key, now) =>
      store.recordFailure({
        scope: REAUTH_ATTEMPT_SCOPE,
        keyHash: hashAttemptKey(REAUTH_ATTEMPT_SCOPE, key),
        now,
        policy: REAUTH_ATTEMPT_POLICY,
      }),
  };
}

/** Utilidad para tests que necesiten IDs únicos de sesión sin BD. */
export function newReauthId(): string {
  return randomUUID();
}

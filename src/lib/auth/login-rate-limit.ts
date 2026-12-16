import {
  LOGIN_ACCOUNT_LIMIT,
  LOGIN_ACCOUNT_WINDOW_MS,
  LOGIN_IP_LIMIT,
  LOGIN_IP_WINDOW_MS,
  systemClock,
  type Clock,
  type RateLimitResult,
} from "../rate-limit/memory-rate-limit";
import { hashAttemptKey, type AttemptStore } from "./attempt-store";

export const LOGIN_IP_SCOPE = "login:ip";
export const LOGIN_ACCOUNT_SCOPE = "login:account";

/**
 * El store bloquea cuando las filas de la ventana son >= maxAttempts, y la fila
 * del intento actual ya está insertada. Para permitir exactamente N intentos
 * (igual que el Map) el tope es N+1. No se reescribe el store: sigue una fila
 * por `recordFailure`, sin tope de cantidad (la purga de 24 h es el límite).
 */
export async function consumePersistentLoginLimits(
  store: AttemptStore,
  input: { ip: string; emailNormalized: string; clock?: Clock },
): Promise<RateLimitResult> {
  const now = (input.clock ?? systemClock).now();
  const ipResult = await store.recordFailure({
    scope: LOGIN_IP_SCOPE,
    keyHash: hashAttemptKey(LOGIN_IP_SCOPE, input.ip),
    now,
    policy: { maxAttempts: LOGIN_IP_LIMIT + 1, windowMs: LOGIN_IP_WINDOW_MS },
  });
  if (ipResult.locked) return { allowed: false, retryAfterSec: ipResult.retryAfterSec };
  const accountResult = await store.recordFailure({
    scope: LOGIN_ACCOUNT_SCOPE,
    keyHash: hashAttemptKey(LOGIN_ACCOUNT_SCOPE, input.emailNormalized),
    now,
    policy: { maxAttempts: LOGIN_ACCOUNT_LIMIT + 1, windowMs: LOGIN_ACCOUNT_WINDOW_MS },
  });
  if (accountResult.locked) return { allowed: false, retryAfterSec: accountResult.retryAfterSec };
  return {
    allowed: true,
    remaining: Math.max(0, Math.min(LOGIN_IP_LIMIT - ipResult.attempts, LOGIN_ACCOUNT_LIMIT - accountResult.attempts)),
  };
}

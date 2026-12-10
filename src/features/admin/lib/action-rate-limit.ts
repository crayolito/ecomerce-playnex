import { checkRateLimit } from "../../../lib/rate-limit/memory-rate-limit";
import { RateLimitedError, type AdminDeps } from "../data/admin-mutation";

/**
 * Techo por acción además del global del orquestador (design §8: `*:60/h`).
 * Corre después de sesión/rol/RL global y antes de tocar dinero.
 */
export function enforceActionRateLimit(
  deps: AdminDeps,
  input: { key: string; limit: number; windowMs: number },
): void {
  const result = checkRateLimit({
    key: input.key,
    limit: input.limit,
    windowMs: input.windowMs,
    clock: deps.clock,
  });
  if (!result.allowed) throw new RateLimitedError(result.retryAfterSec);
}

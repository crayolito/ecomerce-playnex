import "server-only";
import {
  checkRateLimit,
  type Clock,
  type RateLimitResult,
} from "../../rate-limit/memory-rate-limit";
import {
  ipKeyPart,
  type RateLimitSpec,
} from "../../account/rate-limit-keys";

/**
 * Rate limit del flujo Google (AC-SEG-3). Reusa el Map en memoria de Acceso
 * (1 réplica); multi-réplica sigue siendo deuda de Hardening (D-G3).
 */
const FIFTEEN_MIN_MS = 15 * 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;

export const GOOGLE_START_IP = { limit: 10, windowMs: FIFTEEN_MIN_MS } as const;
export const GOOGLE_CALLBACK_IP = { limit: 20, windowMs: FIFTEEN_MIN_MS } as const;
export const GOOGLE_LINK_USER = { limit: 5, windowMs: HOUR_MS } as const;
export const GOOGLE_UNLINK_USER = { limit: 5, windowMs: HOUR_MS } as const;

export function googleStartIpSpec(ip: string | null): RateLimitSpec {
  return { key: `google:start:ip:${ipKeyPart(ip)}`, ...GOOGLE_START_IP };
}

export function googleCallbackIpSpec(ip: string | null): RateLimitSpec {
  return { key: `google:callback:ip:${ipKeyPart(ip)}`, ...GOOGLE_CALLBACK_IP };
}

export function googleLinkUserSpec(userId: string): RateLimitSpec {
  return { key: `google:link:user:${userId}`, ...GOOGLE_LINK_USER };
}

export function googleUnlinkUserSpec(userId: string): RateLimitSpec {
  return { key: `google:unlink:user:${userId}`, ...GOOGLE_UNLINK_USER };
}

export function checkGoogleRateLimit(
  spec: RateLimitSpec,
  clock?: Clock,
): RateLimitResult {
  return checkRateLimit({ ...spec, clock });
}

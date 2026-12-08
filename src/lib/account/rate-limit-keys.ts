import "server-only";
import {
  checkRateLimit,
  type Clock,
  type RateLimitResult,
} from "../rate-limit/memory-rate-limit";

/**
 * Keys nuevas de Cuenta sobre el Map en memoria de Acceso (`checkRateLimit`).
 * No se toca el módulo de Acceso; el límite multi-réplica sigue siendo su deuda.
 */
export type RateLimitSpec = { key: string; limit: number; windowMs: number };

const HOUR_MS = 60 * 60 * 1000;

export const REGISTER_IP = { limit: 5, windowMs: HOUR_MS } as const;
export const REGISTER_EMAIL = { limit: 3, windowMs: HOUR_MS } as const;
export const RESET_IP = { limit: 5, windowMs: HOUR_MS } as const;
export const RESET_ACCOUNT = { limit: 3, windowMs: HOUR_MS } as const;
export const RESET_COMPLETE_IP = { limit: 10, windowMs: HOUR_MS } as const;
export const VERIFY_RESEND_USER = { limit: 3, windowMs: HOUR_MS } as const;
export const VERIFY_RESEND_IP = { limit: 5, windowMs: HOUR_MS } as const;
export const VERIFY_CONFIRM_IP = { limit: 10, windowMs: HOUR_MS } as const;
export const PASSWORD_CHANGE_USER = { limit: 5, windowMs: HOUR_MS } as const;
export const DELIVERY_CONTENT_USER = { limit: 30, windowMs: HOUR_MS } as const;

/** IP no resuelta comparte bucket: fail-closed, nunca se inventa una IP. */
export function ipKeyPart(ip: string | null): string {
  return ip && ip.trim() !== "" ? ip : "0.0.0.0";
}

export function normalizedEmailKeyPart(email: string): string {
  return email.trim().toLowerCase();
}

export function registerIpSpec(ip: string | null): RateLimitSpec {
  return { key: `register:ip:${ipKeyPart(ip)}`, ...REGISTER_IP };
}
export function registerEmailSpec(email: string): RateLimitSpec {
  return { key: `register:email:${normalizedEmailKeyPart(email)}`, ...REGISTER_EMAIL };
}
export function resetIpSpec(ip: string | null): RateLimitSpec {
  return { key: `reset:ip:${ipKeyPart(ip)}`, ...RESET_IP };
}
export function resetAccountSpec(email: string): RateLimitSpec {
  return { key: `reset:account:${normalizedEmailKeyPart(email)}`, ...RESET_ACCOUNT };
}
export function resetCompleteIpSpec(ip: string | null): RateLimitSpec {
  return { key: `reset:complete:ip:${ipKeyPart(ip)}`, ...RESET_COMPLETE_IP };
}
export function verifyResendUserSpec(userId: string): RateLimitSpec {
  return { key: `verify:resend:user:${userId}`, ...VERIFY_RESEND_USER };
}
export function verifyResendIpSpec(ip: string | null): RateLimitSpec {
  return { key: `verify:resend:ip:${ipKeyPart(ip)}`, ...VERIFY_RESEND_IP };
}
export function verifyConfirmIpSpec(ip: string | null): RateLimitSpec {
  return { key: `verify:confirm:ip:${ipKeyPart(ip)}`, ...VERIFY_CONFIRM_IP };
}
export function passwordChangeUserSpec(userId: string): RateLimitSpec {
  return { key: `password:change:user:${userId}`, ...PASSWORD_CHANGE_USER };
}
export function deliveryContentUserSpec(userId: string): RateLimitSpec {
  return { key: `delivery:content:user:${userId}`, ...DELIVERY_CONTENT_USER };
}

/**
 * Verifica en orden y corta al primer rechazo. El orden importa: rate limit
 * antes de Turnstile/BD para no amplificar floods.
 */
export function checkRateLimits(
  specs: RateLimitSpec[],
  clock?: Clock,
): RateLimitResult {
  for (const spec of specs) {
    const result = checkRateLimit({ ...spec, clock });
    if (!result.allowed) return result;
  }
  return { allowed: true, remaining: 0 };
}

export type Clock = { now(): Date };
export const systemClock: Clock = { now: () => new Date() };
export type RateLimitKey = string;
export type RateLimitResult =
  | { allowed: true; remaining: number }
  | { allowed: false; retryAfterSec: number };

type Bucket = { count: number; windowStartMs: number };
const buckets = new Map<RateLimitKey, Bucket>();

export function checkRateLimit(opts: {
  key: RateLimitKey; limit: number; windowMs: number; clock?: Clock;
}): RateLimitResult {
  const clock = opts.clock ?? systemClock;
  const nowMs = clock.now().getTime();
  const existing = buckets.get(opts.key);
  if (!existing || nowMs - existing.windowStartMs >= opts.windowMs) {
    buckets.set(opts.key, { count: 1, windowStartMs: nowMs });
    return { allowed: true, remaining: Math.max(0, opts.limit - 1) };
  }
  if (existing.count >= opts.limit) {
    const elapsed = nowMs - existing.windowStartMs;
    return { allowed: false, retryAfterSec: Math.max(1, Math.ceil((opts.windowMs - elapsed) / 1000)) };
  }
  existing.count += 1;
  return { allowed: true, remaining: Math.max(0, opts.limit - existing.count) };
}

export function resetRateLimit(key?: RateLimitKey): void {
  if (key === undefined) buckets.clear();
  else buckets.delete(key);
}

export function loginIpKey(ip: string): RateLimitKey { return `login:ip:${ip}`; }
export function loginAccountKey(emailNormalized: string): RateLimitKey { return `login:account:${emailNormalized}`; }

export const LOGIN_IP_LIMIT = 10;
export const LOGIN_IP_WINDOW_MS = 15 * 60 * 1000;
export const LOGIN_ACCOUNT_LIMIT = 5;
export const LOGIN_ACCOUNT_WINDOW_MS = 15 * 60 * 1000;

export function checkLoginRateLimits(opts: { ip: string; emailNormalized: string; clock?: Clock }): RateLimitResult {
  const ipResult = checkRateLimit({ key: loginIpKey(opts.ip), limit: LOGIN_IP_LIMIT, windowMs: LOGIN_IP_WINDOW_MS, clock: opts.clock });
  if (!ipResult.allowed) return ipResult;
  const accountResult = checkRateLimit({ key: loginAccountKey(opts.emailNormalized), limit: LOGIN_ACCOUNT_LIMIT, windowMs: LOGIN_ACCOUNT_WINDOW_MS, clock: opts.clock });
  if (!accountResult.allowed) return accountResult;
  return { allowed: true, remaining: Math.min(ipResult.remaining, accountResult.remaining) };
}

import "server-only";
import { RATE_LIMITED } from "../../../lib/errors/codes";
import { BusinessError } from "../../../lib/errors/problem";

type Bucket = { count: number; resetAt: number };

const buckets = new Map<string, Bucket>();

export type RateLimitRule = {
  key: string;
  limit: number;
  windowMs: number;
};

/** Rate limit in-memory (1 réplica). Spec: create 10/10min IP, recover 5/h IP, poll 60/min, claim/link 10/h. */
export function assertRateLimit(rule: RateLimitRule, nowMs = Date.now()): void {
  const current = buckets.get(rule.key);
  if (!current || current.resetAt <= nowMs) {
    buckets.set(rule.key, { count: 1, resetAt: nowMs + rule.windowMs });
    return;
  }
  if (current.count >= rule.limit) {
    const retryAfterSec = Math.max(1, Math.ceil((current.resetAt - nowMs) / 1000));
    const err = new BusinessError(RATE_LIMITED);
    (err as BusinessError & { retryAfterSec: number }).retryAfterSec = retryAfterSec;
    throw err;
  }
  current.count += 1;
}

/** Solo tests. */
export function __resetCheckoutRateLimits(): void {
  buckets.clear();
}

export const CHECKOUT_RL = {
  quoteIp: (ip: string): RateLimitRule => ({
    key: `checkout:quote:${ip}`,
    limit: 30,
    windowMs: 60 * 1000,
  }),
  repurchaseIp: (ip: string): RateLimitRule => ({
    key: `checkout:repurchase:${ip}`,
    limit: 30,
    windowMs: 60 * 1000,
  }),
  createIp: (ip: string): RateLimitRule => ({
    key: `checkout:create:${ip}`,
    limit: 10,
    windowMs: 10 * 60 * 1000,
  }),
  recoverIp: (ip: string): RateLimitRule => ({
    key: `checkout:recover:${ip}`,
    limit: 5,
    windowMs: 60 * 60 * 1000,
  }),
  pollIp: (ip: string): RateLimitRule => ({
    key: `checkout:poll:${ip}`,
    limit: 60,
    windowMs: 60 * 1000,
  }),
  binanceSync: (tokenHash: string, ip: string): RateLimitRule => ({
    key: `checkout:binance-sync:${tokenHash}:${ip}`,
    limit: 30,
    windowMs: 60 * 1000,
  }),
  claimIp: (ip: string): RateLimitRule => ({
    key: `checkout:claim:${ip}`,
    limit: 10,
    windowMs: 60 * 60 * 1000,
  }),
  linkUser: (userId: string): RateLimitRule => ({
    key: `checkout:link:${userId}`,
    limit: 10,
    windowMs: 60 * 60 * 1000,
  }),
} as const;

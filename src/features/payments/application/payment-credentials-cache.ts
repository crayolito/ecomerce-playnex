import "server-only";
import { clearPublishedPaymentQrCache } from "./published-payment-qr-cache";
import {
  resolvePaymentMethodCredentials,
  type PaymentCredentialsKeyring,
  type ResolvePaymentCredentialsDeps,
  type ResolvedPaymentMethodCredentials,
} from "./resolve-payment-credentials";

/**
 * Caché en memoria por proceso de credenciales resueltas (AC-PC-07/29).
 * TTL ≤ 30 s, nunca se serializa al cliente y no cachea `unavailable`.
 */
export const PAYMENT_CREDENTIALS_TTL_MS = 30_000;

export type CredentialsClock = {
  now(): number;
};

const SYSTEM_CLOCK: CredentialsClock = { now: () => Date.now() };

type CacheEntry = {
  value: ResolvedPaymentMethodCredentials;
  expiresAt: number;
};

export type PaymentCredentialsCacheOptions = {
  ttlMs?: number;
  clock?: CredentialsClock;
};

export class PaymentCredentialsCache {
  private readonly entries = new Map<string, CacheEntry>();
  readonly ttlMs: number;
  private readonly clock: CredentialsClock;

  constructor(options: PaymentCredentialsCacheOptions = {}) {
    const requested = options.ttlMs ?? PAYMENT_CREDENTIALS_TTL_MS;
    this.ttlMs = Math.max(0, Math.min(PAYMENT_CREDENTIALS_TTL_MS, Math.floor(requested)));
    this.clock = options.clock ?? SYSTEM_CLOCK;
  }

  get(
    methodCode: string,
    clock: CredentialsClock = this.clock,
  ): ResolvedPaymentMethodCredentials | null {
    if (this.ttlMs <= 0) return null;
    const entry = this.entries.get(methodCode);
    if (!entry) return null;
    if (clock.now() >= entry.expiresAt) {
      this.entries.delete(methodCode);
      return null;
    }
    return entry.value;
  }

  set(
    methodCode: string,
    value: ResolvedPaymentMethodCredentials,
    clock: CredentialsClock = this.clock,
  ): void {
    if (this.ttlMs <= 0) return;
    if (value.source === "unavailable") return;
    this.entries.set(methodCode, {
      value,
      expiresAt: clock.now() + this.ttlMs,
    });
  }

  invalidate(methodCode: string): void {
    this.entries.delete(methodCode);
  }

  clear(): void {
    this.entries.clear();
  }
}

const defaultCache = new PaymentCredentialsCache();

export type CachedPaymentCredentialsDeps = ResolvePaymentCredentialsDeps & {
  clock?: CredentialsClock;
  cache?: PaymentCredentialsCache;
};

/**
 * Cache hit sin query; miss resuelve DB×env×keyring y guarda (salvo unavailable).
 */
export async function getCachedPaymentCredentials(
  methodCode: string,
  deps: CachedPaymentCredentialsDeps,
): Promise<ResolvedPaymentMethodCredentials> {
  const cache = deps.cache ?? defaultCache;
  const clock = deps.clock ?? { now: () => Date.now() };
  const hit = cache.get(methodCode, clock);
  if (hit) return hit;

  const resolved = await resolvePaymentMethodCredentials(methodCode, {
    db: deps.db,
    env: deps.env,
    keyring: deps.keyring,
  });
  cache.set(methodCode, resolved, clock);
  return resolved;
}

export function invalidatePaymentCredentials(
  methodCode: string,
  cache: PaymentCredentialsCache = defaultCache,
): void {
  cache.invalidate(methodCode);
}

export function clearPaymentCredentialsCache(
  cache: PaymentCredentialsCache = defaultCache,
): void {
  cache.clear();
  // Los tests que resetean la caché de credenciales esperan un estado limpio
  // de módulo; el QR fijo no debe filtrar versión publicada entre escenarios.
  clearPublishedPaymentQrCache();
}

// Export para tests que necesitan inyectar keyring sin tocar el default.
export type { PaymentCredentialsKeyring };

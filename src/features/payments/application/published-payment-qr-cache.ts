import "server-only";

/**
 * Caché en memoria por proceso de la versión publicada del QR fijo
 * (U7/AC-PC-29): TTL ≤ 30 s, 1 query en frío y 0 en caliente. Se invalida al
 * publicar, adjuntar o hacer rollback (U5) para que un checkout nuevo vea la
 * versión vigente sin esperar al TTL.
 */
export const PAYMENT_QR_CACHE_TTL_MS = 30_000;

export type PublishedPaymentQr = {
  id: string;
  version: number;
  publicId: string;
  format: string;
  sha256: string;
};

export type PaymentQrClock = {
  now(): number;
};

const SYSTEM_CLOCK: PaymentQrClock = { now: () => Date.now() };

export type PaymentQrDb = {
  query(text: string, values?: unknown[]): Promise<{ rows: unknown[] }>;
};

type CacheEntry = {
  value: PublishedPaymentQr | null;
  expiresAt: number;
};

export type PaymentQrCacheOptions = {
  ttlMs?: number;
  clock?: PaymentQrClock;
};

export class PaymentQrCache {
  private readonly entries = new Map<string, CacheEntry>();
  readonly ttlMs: number;
  private readonly clock: PaymentQrClock;

  constructor(options: PaymentQrCacheOptions = {}) {
    const requested = options.ttlMs ?? PAYMENT_QR_CACHE_TTL_MS;
    this.ttlMs = Math.max(0, Math.min(PAYMENT_QR_CACHE_TTL_MS, Math.floor(requested)));
    this.clock = options.clock ?? SYSTEM_CLOCK;
  }

  /** `undefined` = miss; `null` = miss cacheado (no hay versión publicada). */
  get(
    methodCode: string,
    clock: PaymentQrClock = this.clock,
  ): PublishedPaymentQr | null | undefined {
    if (this.ttlMs <= 0) return undefined;
    const entry = this.entries.get(methodCode);
    if (!entry) return undefined;
    if (clock.now() >= entry.expiresAt) {
      this.entries.delete(methodCode);
      return undefined;
    }
    return entry.value;
  }

  set(
    methodCode: string,
    value: PublishedPaymentQr | null,
    clock: PaymentQrClock = this.clock,
  ): void {
    if (this.ttlMs <= 0) return;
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

const defaultCache = new PaymentQrCache();

function parsePublishedQrRow(raw: unknown): PublishedPaymentQr | null {
  if (typeof raw !== "object" || raw === null) return null;
  const row = raw as Record<string, unknown>;
  const id = row.id;
  const version = row.version;
  const publicId = row.public_id;
  const format = row.format;
  const sha256 = row.sha256;
  if (typeof id !== "string" || id.length === 0) return null;
  if (typeof version !== "number" || !Number.isInteger(version) || version < 1) {
    return null;
  }
  if (typeof publicId !== "string" || publicId.length === 0) return null;
  if (typeof format !== "string" || format.length === 0) return null;
  if (typeof sha256 !== "string" || !/^[0-9a-f]{64}$/i.test(sha256)) return null;
  return {
    id,
    version,
    publicId,
    format: format.toLowerCase(),
    sha256: sha256.toLowerCase(),
  };
}

export type CachedPublishedPaymentQrDeps = {
  db: PaymentQrDb;
  cache?: PaymentQrCache;
  clock?: PaymentQrClock;
};

export async function getCachedPublishedPaymentQr(
  methodCode: string,
  deps: CachedPublishedPaymentQrDeps,
): Promise<PublishedPaymentQr | null> {
  const cache = deps.cache ?? defaultCache;
  const clock = deps.clock ?? SYSTEM_CLOCK;
  const hit = cache.get(methodCode, clock);
  if (hit !== undefined) return hit;

  const result = await deps.db.query(
    `SELECT id::text AS id,
            version,
            public_id,
            format,
            encode(sha256, 'hex') AS sha256
       FROM payment_qr_versions
      WHERE method_code = $1 AND status = 'published'
      ORDER BY version DESC
      LIMIT 1`,
    [methodCode],
  );
  const value = parsePublishedQrRow(result.rows[0]);
  // No se cachea la ausencia de QR: recién publicado debe verse sin esperar TTL.
  if (value !== null) cache.set(methodCode, value, clock);
  return value;
}

export function invalidatePublishedPaymentQr(
  methodCode: string,
  cache: PaymentQrCache = defaultCache,
): void {
  cache.invalidate(methodCode);
}

export function clearPublishedPaymentQrCache(
  cache: PaymentQrCache = defaultCache,
): void {
  cache.clear();
}

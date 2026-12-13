import "server-only";
import { OAUTH_FAILED } from "../../errors/codes";
import { BusinessError } from "../../errors/problem";
import { GOOGLE_JWKS_URI } from "./config";
import {
  GoogleClaimError,
  verifyGoogleIdToken,
  type GoogleIdTokenClaims,
  type GoogleJwk,
} from "./id-token";

/**
 * JWKS de Google cacheado en memoria con TTL (AC-OAUTH-5). En un `kid`
 * desconocido el caller vuelve a pedirlo una vez (rotación de claves). Sin
 * reintentos: un fallo es `OAUTH_FAILED`.
 */
export type GoogleJwks = { keys: GoogleJwk[] };

type CacheEntry = { keys: GoogleJwk[]; expiresAtMs: number };

const DEFAULT_TTL_MS = 60 * 60 * 1000;
let cache: CacheEntry | null = null;

export type GoogleJwksDeps = {
  fetchFn?: typeof fetch;
  now?: () => Date;
  ttlMs?: number;
  /** Ignora el cache (rotación de `kid`): se usa una vez ante `KID` desconocido. */
  force?: boolean;
};

function isGoogleJwk(value: unknown): value is GoogleJwk {
  if (typeof value !== "object" || value === null) return false;
  const record = value as Record<string, unknown>;
  return (
    record.kty === "RSA" &&
    typeof record.kid === "string" &&
    typeof record.n === "string" &&
    typeof record.e === "string"
  );
}

export async function getGoogleJwks(
  deps: GoogleJwksDeps = {},
): Promise<GoogleJwks> {
  const now = deps.now?.() ?? new Date();
  if (!deps.force && cache && cache.expiresAtMs > now.getTime()) {
    return { keys: cache.keys };
  }

  const fetchFn = deps.fetchFn ?? fetch;
  let response: Response;
  try {
    response = await fetchFn(GOOGLE_JWKS_URI, {
      headers: { accept: "application/json" },
      signal: AbortSignal.timeout(5_000),
      cache: "no-store",
    });
  } catch {
    throw new BusinessError(OAUTH_FAILED);
  }
  if (!response.ok) throw new BusinessError(OAUTH_FAILED);

  let body: unknown;
  try {
    body = await response.json();
  } catch {
    throw new BusinessError(OAUTH_FAILED);
  }
  const rawKeys =
    typeof body === "object" && body !== null
      ? (body as Record<string, unknown>).keys
      : undefined;
  const keys = Array.isArray(rawKeys) ? rawKeys.filter(isGoogleJwk) : [];
  if (keys.length === 0) throw new BusinessError(OAUTH_FAILED);

  cache = {
    keys,
    expiresAtMs: now.getTime() + (deps.ttlMs ?? DEFAULT_TTL_MS),
  };
  return { keys };
}

/**
 * Verifica el ID token con el JWKS cacheado. Si el `kid` no está en el cache,
 * refresca UNA vez (rotación de claves de Google) y reintenta.
 */
export async function verifyGoogleIdTokenWithJwks(
  input: { idToken: string; clientId: string; nonce: string; now?: Date },
  deps: GoogleJwksDeps = {},
): Promise<GoogleIdTokenClaims> {
  const first = await getGoogleJwks(deps);
  try {
    return verifyGoogleIdToken({ ...input, keys: first.keys });
  } catch (error) {
    if (error instanceof GoogleClaimError && error.reason === "KID") {
      const refreshed = await getGoogleJwks({ ...deps, force: true });
      return verifyGoogleIdToken({ ...input, keys: refreshed.keys });
    }
    throw error;
  }
}

/** Solo tests: aísla el cache entre casos. */
export function __resetGoogleJwksCache(): void {
  cache = null;
}

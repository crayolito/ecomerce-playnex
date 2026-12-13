import { createHash, randomBytes, timingSafeEqual } from "node:crypto";

/**
 * PKCE (RFC 7636) y valores CSRF del flujo OAuth. Todo con CSPRNG
 * (`randomBytes`): nunca `Math.random` ni timestamps como entropía.
 *
 * `state`/`nonce` ≥32 bytes (AC-OAUTH-1); el `verifier` queda en 64 chars,
 * dentro del rango 43–128 que exige Google.
 */
export function randomUrlSafe(bytes: number): string {
  if (!Number.isInteger(bytes) || bytes < 16) {
    throw new Error("randomUrlSafe: bytes insuficientes");
  }
  return randomBytes(bytes).toString("base64url");
}

export function createOAuthState(): string {
  return randomUrlSafe(32);
}

export function createOAuthNonce(): string {
  return randomUrlSafe(32);
}

export function createCodeVerifier(): string {
  return randomUrlSafe(48);
}

export function codeChallengeS256(codeVerifier: string): string {
  return createHash("sha256").update(codeVerifier).digest("base64url");
}

/** Comparación de strings en tiempo constante (state/nonce, AC-OAUTH-3). */
export function timingSafeEqualString(a: string, b: string): boolean {
  const left = Buffer.from(a, "utf8");
  const right = Buffer.from(b, "utf8");
  if (left.length !== right.length) return false;
  return timingSafeEqual(left, right);
}

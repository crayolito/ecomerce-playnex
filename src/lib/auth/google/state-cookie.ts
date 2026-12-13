import "server-only";
import { cookies } from "next/headers";
import {
  OAUTH_STATE_COOKIE,
  clearedOAuthStateCookieOptions,
  oauthStateCookieOptions,
  signOAuthState,
  type OAuthStatePayload,
} from "./state";

/**
 * Puente con `next/headers` para la cookie de estado OAuth. Vive aparte de
 * `state.ts` (puro) para que firma/verificación se puedan probar sin Next.
 */
export async function writeOAuthStateCookie(
  payload: OAuthStatePayload,
  secret: string,
): Promise<void> {
  const jar = await cookies();
  jar.set(OAUTH_STATE_COOKIE, signOAuthState(payload, secret), oauthStateCookieOptions());
}

export async function readOAuthStateCookie(): Promise<string | null> {
  const jar = await cookies();
  const raw = jar.get(OAUTH_STATE_COOKIE)?.value?.trim();
  return raw || null;
}

export async function clearOAuthStateCookie(): Promise<void> {
  const jar = await cookies();
  jar.set(OAUTH_STATE_COOKIE, "", clearedOAuthStateCookieOptions());
}

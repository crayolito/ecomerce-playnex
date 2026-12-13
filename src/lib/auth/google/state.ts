import { createHmac, timingSafeEqual } from "node:crypto";
import { safeReturnTo, type OAuthIntent } from "./authorize-url";

/**
 * Estado del flujo OAuth (AC-OAUTH-1/3): `state`, `nonce`, `code_verifier`,
 * intención y (solo en link) el `userId` de la sesión. Viaja en una cookie
 * HttpOnly firmada con HMAC-SHA256; el cliente no puede leerla ni falsificarla
 * sin el secreto del servidor.
 */
export const OAUTH_STATE_COOKIE = "playnex_oauth_state";
export const OAUTH_STATE_TTL_MS = 10 * 60 * 1000;
const CLOCK_SKEW_MS = 60 * 1000;

export type OAuthStatePayload = {
  state: string;
  nonce: string;
  verifier: string;
  intent: OAuthIntent;
  userId: string | null;
  returnTo: string;
  /** Epoch ms de emisión. */
  iat: number;
};

export type OAuthCookieOptions = {
  httpOnly: true;
  secure: boolean;
  sameSite: "lax";
  path: "/";
  maxAge: number;
};

export function cookieSecure(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.NODE_ENV === "production" || env.PLAYNEX_COOKIE_SECURE === "1";
}

/** Opciones de la cookie de estado (mismas para escribir y borrar, `maxAge` aparte). */
export function oauthStateCookieOptions(
  env: NodeJS.ProcessEnv = process.env,
): OAuthCookieOptions {
  return {
    httpOnly: true,
    secure: cookieSecure(env),
    sameSite: "lax",
    path: "/",
    maxAge: Math.floor(OAUTH_STATE_TTL_MS / 1000),
  };
}

export function clearedOAuthStateCookieOptions(
  env: NodeJS.ProcessEnv = process.env,
): OAuthCookieOptions {
  return { ...oauthStateCookieOptions(env), maxAge: 0 };
}

function hmac(secret: string, body: string): Buffer {
  return createHmac("sha256", secret).update(body, "utf8").digest();
}

export function signOAuthState(payload: OAuthStatePayload, secret: string): string {
  const body = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  return `${body}.${hmac(secret, body).toString("base64url")}`;
}

function isPayload(value: unknown, now: number): value is OAuthStatePayload {
  if (typeof value !== "object" || value === null) return false;
  const record = value as Record<string, unknown>;
  const { state, nonce, verifier, intent, userId, returnTo, iat } = record;
  if (typeof state !== "string" || state.length < 43) return false;
  if (typeof nonce !== "string" || nonce.length < 43) return false;
  if (
    typeof verifier !== "string" ||
    !/^[A-Za-z0-9_-]{43,128}$/.test(verifier)
  ) {
    return false;
  }
  if (intent !== "login" && intent !== "link") return false;
  if (intent === "link") {
    if (typeof userId !== "string" || userId.trim() === "") return false;
  } else if (userId !== null) {
    return false;
  }
  if (typeof returnTo !== "string" || safeReturnTo(returnTo) !== returnTo) {
    return false;
  }
  if (typeof iat !== "number" || !Number.isFinite(iat)) return false;
  if (iat > now + CLOCK_SKEW_MS) return false;
  if (now - iat > OAUTH_STATE_TTL_MS) return false;
  return true;
}

/** Verifica firma, forma y vencimiento (10 min). Devuelve `null` si algo falla. */
export function verifyOAuthState(
  signed: string,
  secret: string,
  now: Date = new Date(),
): OAuthStatePayload | null {
  const parts = signed.split(".");
  if (parts.length !== 2) return null;
  const [body, signature] = parts;
  if (!body || !signature) return null;
  const expected = hmac(secret, body);
  let received: Buffer;
  try {
    received = Buffer.from(signature, "base64url");
  } catch {
    return null;
  }
  if (received.length !== expected.length) return null;
  if (!timingSafeEqual(received, expected)) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
  } catch {
    return null;
  }
  return isPayload(parsed, now.getTime()) ? parsed : null;
}

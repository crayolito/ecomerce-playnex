import { SESSION_ABSOLUTE_TTL_MS, SESSION_COOKIE_NAME } from "./types";

export type SessionCookieFlags = {
  name: string; value: string; httpOnly: true; secure: boolean; sameSite: "lax"; path: "/"; maxAge: number;
};

export function buildSessionCookieOptions(
  plaintext: string,
  opts?: { secure?: boolean; maxAgeSec?: number; env?: NodeJS.ProcessEnv },
): SessionCookieFlags {
  const env = opts?.env ?? process.env;
  const secure = opts?.secure ?? (env.NODE_ENV === "production" || env.PLAYNEX_COOKIE_SECURE === "1");
  return {
    name: SESSION_COOKIE_NAME, value: plaintext, httpOnly: true, secure, sameSite: "lax", path: "/",
    maxAge: opts?.maxAgeSec ?? Math.floor(SESSION_ABSOLUTE_TTL_MS / 1000),
  };
}

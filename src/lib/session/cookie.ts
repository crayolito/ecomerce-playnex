import "server-only";
import { cookies } from "next/headers";
import { buildSessionCookieOptions, type SessionCookieFlags } from "./cookie-options";
import { SESSION_COOKIE_NAME } from "./types";

export type { SessionCookieFlags };
export { buildSessionCookieOptions };

export async function readSessionCookie(): Promise<string | null> {
  const jar = await cookies();
  const raw = jar.get(SESSION_COOKIE_NAME)?.value?.trim();
  return raw || null;
}

export async function setSessionCookie(plaintext: string): Promise<void> {
  const jar = await cookies();
  const opts = buildSessionCookieOptions(plaintext);
  jar.set(opts.name, opts.value, {
    httpOnly: opts.httpOnly, secure: opts.secure, sameSite: opts.sameSite, path: opts.path, maxAge: opts.maxAge,
  });
}

export async function clearSessionCookie(): Promise<void> {
  const jar = await cookies();
  jar.set(SESSION_COOKIE_NAME, "", {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production" || process.env.PLAYNEX_COOKIE_SECURE === "1",
    sameSite: "lax", path: "/", maxAge: 0,
  });
}

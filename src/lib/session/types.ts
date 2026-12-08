export type SessionRole = "customer" | "reseller" | "admin";
export type SessionDTO = { userId: string; role: SessionRole };
export type Clock = { now(): Date };
export const systemClock: Clock = { now: () => new Date() };
export const SESSION_ABSOLUTE_TTL_MS = 30 * 24 * 60 * 60 * 1000;
export const SESSION_IDLE_TTL_MS = 7 * 24 * 60 * 60 * 1000;
export const SESSION_TOUCH_THROTTLE_MS = 5 * 60 * 1000;
export const SESSION_COOKIE_NAME = "playnex_session";
export function isSessionRole(value: string): value is SessionRole {
  return value === "customer" || value === "reseller" || value === "admin";
}

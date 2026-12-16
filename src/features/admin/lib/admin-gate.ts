import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Puerta de acceso admin (opción A): el valor de `ADMIN_GATE_SECRET` es a la vez
 * el segmento secreto de entrada y la clave HMAC de la cookie firmada.
 * Si la variable falta, la puerta queda apagada (fail-open) y `proxy.ts` loguea
 * el aviso estructurado; el módulo no loguea acá para seguir siendo puro.
 */
export const ADMIN_GATE_ENV = "ADMIN_GATE_SECRET" as const;
export const ADMIN_GATE_COOKIE_NAME = "playnex_admin_gate";
export const ADMIN_GATE_ENTRY_PREFIX = "/_admin-gate";
export const ADMIN_GATE_COOKIE_MAX_AGE_SEC = 30 * 24 * 60 * 60;
/** No es slug público válido (termina en guion) → cae en el 404 del sitio (`[slug]/not-found.tsx`). */
export const ADMIN_GATE_NOT_FOUND_PATH = "/404-";

const TOKEN_VERSION = "v1";
const TOKEN_MESSAGE = "playnex-admin-gate:v1";

export type AdminGateEnv = Record<string, string | undefined> & {
  ADMIN_GATE_SECRET?: string;
};

export function readAdminGateSecret(env: AdminGateEnv = process.env): string | null {
  const raw = env.ADMIN_GATE_SECRET;
  if (typeof raw !== "string") return null;
  const secret = raw.trim();
  return secret.length > 0 ? secret : null;
}

/** `/admin` y `/admin/**` exactamente; no incluye `/admin-preview`, `/api/admin` ni `/adminx`. */
export function isAdminAreaPath(pathname: string): boolean {
  return pathname === "/admin" || pathname.startsWith("/admin/");
}

export function isAdminGateEntryPath(pathname: string): boolean {
  return (
    pathname === ADMIN_GATE_ENTRY_PREFIX ||
    pathname.startsWith(`${ADMIN_GATE_ENTRY_PREFIX}/`)
  );
}

export function adminGateEntryPath(secret: string): string {
  return `${ADMIN_GATE_ENTRY_PREFIX}/${secret}`;
}

export function signAdminGateCookie(secret: string): string {
  const signature = createHmac("sha256", secret)
    .update(TOKEN_MESSAGE)
    .digest("base64url");
  return `${TOKEN_VERSION}.${signature}`;
}

function timingSafeStringEqual(left: string, right: string): boolean {
  const a = Buffer.from(left, "utf8");
  const b = Buffer.from(right, "utf8");
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

export function verifyAdminGateCookie(
  cookieValue: string | null | undefined,
  secret: string,
): boolean {
  if (!cookieValue) return false;
  if (!cookieValue.startsWith(`${TOKEN_VERSION}.`)) return false;
  return timingSafeStringEqual(cookieValue, signAdminGateCookie(secret));
}

export type AdminGateCookieToIssue = {
  name: typeof ADMIN_GATE_COOKIE_NAME;
  value: string;
  options: {
    httpOnly: true;
    secure: true;
    sameSite: "strict";
    path: "/";
    maxAge: number;
  };
};

/**
 * Cookie a emitir en un login admin exitoso: sin secreto (puerta apagada) o con
 * una cookie ya válida no emite nada; si falta o es inválida, devuelve la cookie
 * firmada con los mismos flags que entrega `proxy.ts` en la entrada secreta.
 */
export function adminGateCookieToIssue(
  secret: string | null,
  currentCookieValue: string | null | undefined,
): AdminGateCookieToIssue | null {
  if (!secret) return null;
  if (verifyAdminGateCookie(currentCookieValue, secret)) return null;
  return {
    name: ADMIN_GATE_COOKIE_NAME,
    value: signAdminGateCookie(secret),
    options: {
      httpOnly: true,
      secure: true,
      sameSite: "strict",
      path: "/",
      maxAge: ADMIN_GATE_COOKIE_MAX_AGE_SEC,
    },
  };
}

export function isAdminGateEntryMatch(pathname: string, secret: string): boolean {
  return timingSafeStringEqual(pathname, adminGateEntryPath(secret));
}

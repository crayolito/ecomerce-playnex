import type { SessionRole } from "../../../lib/session/types";

export const DEFAULT_POST_LOGIN_PATH = "/cuenta";
export const ADMIN_POST_LOGIN_PATH = "/admin";

/**
 * Solo rutas internas del sitio: rechaza URLs absolutas y protocol-relative
 * (`//host`) para evitar redirecciones abiertas.
 */
export function isSafeInternalPath(value: string | null | undefined): value is string {
  return typeof value === "string" && value.startsWith("/") && !value.startsWith("//");
}

/**
 * Destino de navegación tras un login exitoso: `nextPath` seguro tiene prioridad;
 * si no hay, `admin` va a `/admin` solo cuando la zona admin es accesible en este
 * request (puerta apagada o cookie válida); cliente y revendedor van a `/cuenta`.
 */
export function resolvePostLoginTarget(input: {
  role: SessionRole;
  nextPath?: string | null;
  canViewAdminArea: boolean;
}): string {
  if (isSafeInternalPath(input.nextPath)) return input.nextPath;
  if (input.role === "admin" && input.canViewAdminArea) return ADMIN_POST_LOGIN_PATH;
  return DEFAULT_POST_LOGIN_PATH;
}

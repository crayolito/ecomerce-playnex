import type { SessionRole } from "../../../lib/session/types";

export const DEFAULT_POST_LOGIN_PATH = "/cuenta";
export const ADMIN_POST_LOGIN_PATH = "/admin";
/** Fail-closed para admin si la puerta no se puede asegurar: ni panel ni cuenta. */
export const ADMIN_GATE_FAILCLOSED_PATH = "/";

/**
 * Solo rutas internas del sitio: rechaza URLs absolutas y protocol-relative
 * (`//host`) para evitar redirecciones abiertas.
 */
export function isSafeInternalPath(value: string | null | undefined): value is string {
  return typeof value === "string" && value.startsWith("/") && !value.startsWith("//");
}

function isCuentaPath(value: string): boolean {
  try {
    const pathname = new URL(value, "http://internal.invalid").pathname;
    return pathname === "/cuenta" || pathname.startsWith("/cuenta/");
  } catch {
    return true; // no parseable: para admin se descarta
  }
}

/**
 * Destino de navegación tras un login exitoso: `nextPath` seguro tiene prioridad;
 * si no hay, `admin` va a `/admin` (la puerta se asegura en el borde) salvo que
 * no se pueda asegurar (fail-closed a `/`); cliente y revendedor van a `/cuenta`.
 * Para admin, un `nextPath` que apunta a `/cuenta` se ignora.
 */
export function resolvePostLoginTarget(input: {
  role: SessionRole;
  nextPath?: string | null;
  canViewAdminArea: boolean;
}): string {
  const safeNext = isSafeInternalPath(input.nextPath) ? input.nextPath : null;
  if (input.role === "admin") {
    if (safeNext && !isCuentaPath(safeNext)) return safeNext;
    return input.canViewAdminArea ? ADMIN_POST_LOGIN_PATH : ADMIN_GATE_FAILCLOSED_PATH;
  }
  if (safeNext) return safeNext;
  return DEFAULT_POST_LOGIN_PATH;
}

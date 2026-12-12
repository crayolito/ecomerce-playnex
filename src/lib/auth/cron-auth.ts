import { timingSafeEqual } from "node:crypto";
import {
  INTERNAL_TICK_NOT_CONFIGURED,
  INTERNAL_TICK_UNAUTHORIZED,
} from "../errors/codes";
import { BusinessError, toProblemResponse } from "../errors/problem";
import { resolveClientIp } from "../net/client-ip";
import { consoleSecuritySink, type SecurityEventSink } from "../log/security-event";

/**
 * Comparación en tiempo constante. Longitudes distintas fallan sin comparar
 * (nunca se filtra el prefijo correcto por timing).
 */
export function secretsEqual(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  if (left.length !== right.length) return false;
  return timingSafeEqual(left, right);
}

export type CronAuthReason = "not_configured" | "missing_token" | "invalid_token";

export type CronAuthResult =
  | { readonly ok: true }
  | { readonly ok: false; readonly reason: CronAuthReason };

type CronAuthInput = {
  readonly headers: Headers;
  /** Ruta del tick (`instance`); viaja al evento de seguridad. */
  readonly action: string;
  readonly ip: string | null;
  readonly env?: { readonly CRON_SECRET?: string; readonly CRON_SECRET_PREVIOUS?: string };
  readonly sink?: SecurityEventSink;
};

/**
 * Verificación pura del Bearer de los ticks: recibe `Headers` como dato y la IP
 * ya resuelta (sin `server-only`), así se testea sin montar un handler.
 *
 * Ventana de rotación: `CRON_SECRET_PREVIOUS` es opcional y solo vale durante
 * el cambio; vacío o ausente = deshabilitado. Sin `CRON_SECRET` no hay gate
 * posible: `not_configured` (503, misconfig del servidor, no authn).
 */
export function verifyCronBearer(input: CronAuthInput): CronAuthResult {
  const env = input.env ?? process.env;
  const primary = (env.CRON_SECRET ?? "").trim();
  const previous = (env.CRON_SECRET_PREVIOUS ?? "").trim();
  const auth = input.headers.get("authorization") ?? "";
  const token = auth.startsWith("Bearer ") ? auth.slice(7).trim() : "";

  if (!primary) {
    // Misconfig del servidor: no es un evento de authn. Sin token ni headers.
    console.error(
      JSON.stringify({
        type: "security",
        event: "tick_auth_not_configured",
        action: input.action,
        at: new Date().toISOString(),
      }),
    );
    return { ok: false, reason: "not_configured" };
  }
  if (!token) {
    deny(input, "authn_missing");
    return { ok: false, reason: "missing_token" };
  }

  const matchesPrimary = secretsEqual(token, primary);
  const matchesPrevious = previous !== "" && secretsEqual(token, previous);
  if (matchesPrimary || matchesPrevious) return { ok: true };
  deny(input, "authz_denied");
  return { ok: false, reason: "invalid_token" };
}

function deny(input: CronAuthInput, event: "authn_missing" | "authz_denied"): void {
  const sink = input.sink ?? consoleSecuritySink;
  sink({
    event,
    action: input.action,
    userId: null,
    ip: input.ip,
    at: new Date().toISOString(),
  });
}

/**
 * Gate único de los ticks internos (un solo lugar, un solo control).
 * Devuelve la respuesta de corte (401/503) o `null` si el request sigue.
 */
export function requireCronBearer(req: Request, instance: string): Response | null {
  const result = verifyCronBearer({
    headers: req.headers,
    action: instance,
    ip: resolveClientIp(req),
  });
  if (result.ok) return null;
  const code =
    result.reason === "not_configured"
      ? INTERNAL_TICK_NOT_CONFIGURED
      : INTERNAL_TICK_UNAUTHORIZED;
  return toProblemResponse(new BusinessError(code), { instance });
}

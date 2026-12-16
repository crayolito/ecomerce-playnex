import { checkRateLimit } from "../../../lib/rate-limit/memory-rate-limit";
import { resolveClientIp } from "../../../lib/net/client-ip";
import { logEvent } from "../../../lib/log/app-log";
import {
  CSP_REPORT_LIMIT,
  CSP_REPORT_MAX_BYTES,
  CSP_REPORT_WINDOW_MS,
  cspReportMediaType,
  cspReportRateKey,
  extractCspViolations,
  readBodyLimited,
} from "../../../lib/security/csp-report";

function methodNotAllowed(_request: Request): Response {
  return new Response(null, { status: 405, headers: { allow: "POST" } });
}

export const GET = methodNotAllowed;
export const HEAD = methodNotAllowed;
export const PUT = methodNotAllowed;
export const PATCH = methodNotAllowed;
export const DELETE = methodNotAllowed;

/**
 * Recibe violaciones CSP sin persistirlas. El tope de tamaño y el cupo por IP
 * evitan que un cliente llene el log; no se guarda el cuerpo crudo.
 */
export async function POST(request: Request): Promise<Response> {
  const ip = resolveClientIp(request) ?? "unknown";
  const limit = checkRateLimit({
    key: cspReportRateKey(ip),
    limit: CSP_REPORT_LIMIT,
    windowMs: CSP_REPORT_WINDOW_MS,
  });
  if (!limit.allowed) {
    return new Response(null, {
      status: 429,
      headers: { "retry-after": String(limit.retryAfterSec) },
    });
  }

  const media = cspReportMediaType(request.headers.get("content-type"));
  if (!media) return new Response(null, { status: 415 });

  const declared = Number(request.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > CSP_REPORT_MAX_BYTES) {
    return new Response(null, { status: 413 });
  }

  const body = await readBodyLimited(request, CSP_REPORT_MAX_BYTES);
  if (body === "too-big") return new Response(null, { status: 413 });

  let parsed: unknown;
  try {
    parsed = JSON.parse(new TextDecoder().decode(body));
  } catch {
    return new Response(null, { status: 400 });
  }

  for (const violation of extractCspViolations(parsed)) {
    logEvent("warn", "csp_violation", violation);
  }
  return new Response(null, { status: 204 });
}

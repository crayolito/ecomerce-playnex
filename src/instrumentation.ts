import {
  CORRELATION_HEADER,
  REQUEST_ID_HEADER,
  resolveCorrelationId,
  resolveRequestId,
} from "./lib/errors/correlation";
import { describeError, logEvent } from "./lib/log/app-log";

type ErrorRequest = Readonly<{
  path: string;
  method: string;
  headers: NodeJS.Dict<string | string[]>;
}>;

type ErrorContext = Readonly<{
  routerKind: string;
  routePath: string;
  routeType: string;
}>;

function firstHeader(headers: ErrorRequest["headers"], name: string): string | null {
  const target = name.toLowerCase();
  for (const [key, raw] of Object.entries(headers)) {
    if (key.toLowerCase() !== target) continue;
    if (Array.isArray(raw)) return raw[0] ?? null;
    return typeof raw === "string" ? raw : null;
  }
  return null;
}

function pathWithoutQuery(path: string): string {
  const queryAt = path.indexOf("?");
  return queryAt === -1 ? path : path.slice(0, queryAt);
}

/**
 * Manejador global de errores de servidor de Next (AC-OBS-10): una línea JSON
 * plana por error capturado, con los IDs de la request y sin query/headers.
 * No registra hooks con efectos de red/BD ni lanza nunca.
 */
export function onRequestError(
  error: unknown,
  request: ErrorRequest,
  context: ErrorContext,
): void {
  try {
    const correlationId = resolveCorrelationId(
      firstHeader(request.headers, CORRELATION_HEADER),
    );
    const requestId = resolveRequestId(firstHeader(request.headers, REQUEST_ID_HEADER));
    logEvent("error", "request.error", {
      correlationId,
      requestId,
      path: pathWithoutQuery(request.path),
      method: request.method,
      routePath: context.routePath,
      routeType: context.routeType,
      routerKind: context.routerKind,
      error: describeError(error),
    });
  } catch {
    // Observabilidad best-effort: nunca cambia la respuesta al usuario.
  }
}

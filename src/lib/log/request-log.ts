import type { RequestIds } from "../errors/correlation";
import { requestIdsFromRequest } from "../errors/correlation";
import { describeError, logEvent } from "./app-log";

type LoggableRequest = {
  url: string;
  method: string;
  headers: { get(name: string): string | null };
};

/**
 * Línea de error de Route Handler con la allowlist de D7: solo IDs, `route`
 * (template de la ruta, nunca la URL cruda con token), método, status y error
 * redactado. Nunca body, query, cookies ni headers.
 */
export function logRequestError(input: {
  event: string;
  request: LoggableRequest;
  route: string;
  status?: number;
  ids?: RequestIds;
  error?: unknown;
}): void {
  const ids = input.ids ?? requestIdsFromRequest(input.request);
  logEvent("error", input.event, {
    correlationId: ids.correlationId,
    requestId: ids.requestId,
    route: input.route,
    method: input.request.method.toUpperCase(),
    status: input.status ?? 500,
    error: input.error === undefined ? undefined : describeError(input.error),
  });
}

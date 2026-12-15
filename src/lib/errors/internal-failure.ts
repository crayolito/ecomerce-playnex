import { INTERNAL_ERROR } from "./codes";
import { BusinessError, toProblemResponse } from "./problem";
import { newCorrelationId, requestIdsFromRequest } from "./correlation";
import { describeError, logEvent } from "../log/app-log";
import { logRequestError } from "../log/request-log";

/**
 * Falla inesperada de una ruta interna: 500 opaco hacia afuera (nunca el
 * mensaje real) y UNA línea de log con correlationId hacia adentro, para atar
 * el incidente al log de aplicación. `instance` es la ruta problem+json.
 * Con `request`, los IDs y el contexto de log salen de la request entrante.
 */
export function internalFailure(
  instance: string,
  event: string,
  err: unknown,
  request?: Request,
): Response {
  if (request) {
    const ids = requestIdsFromRequest(request);
    logRequestError({ event, request, route: instance, ids, error: err });
    return toProblemResponse(new BusinessError(INTERNAL_ERROR, undefined, ids.correlationId), {
      instance,
      correlationId: ids.correlationId,
      requestId: ids.requestId,
    });
  }
  const correlationId = newCorrelationId();
  logEvent("error", event, {
    route: instance,
    correlationId,
    error: describeError(err),
  });
  return toProblemResponse(new BusinessError(INTERNAL_ERROR, undefined, correlationId), { instance });
}

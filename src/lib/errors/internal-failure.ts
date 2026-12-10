import { INTERNAL_ERROR } from "./codes";
import { BusinessError, toProblemResponse } from "./problem";
import { newCorrelationId } from "./correlation";
import { describeError, logEvent } from "../log/app-log";

/**
 * Falla inesperada de una ruta interna: 500 opaco hacia afuera (nunca el
 * mensaje real) y UNA línea de log con correlationId hacia adentro, para atar
 * el incidente al log de aplicación. `instance` es la ruta problem+json.
 */
export function internalFailure(instance: string, event: string, err: unknown): Response {
  const correlationId = newCorrelationId();
  logEvent("error", event, {
    route: instance,
    correlationId,
    error: describeError(err),
  });
  return toProblemResponse(new BusinessError(INTERNAL_ERROR, undefined, correlationId), { instance });
}

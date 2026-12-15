import type { AccesoError } from "./codes";
import { INTERNAL_ERROR } from "./codes";
import {
  CORRELATION_HEADER,
  requestIdsFromRequest,
  type RequestIds,
} from "./correlation";
import { BusinessError, toProblemResponse } from "./problem";
import { logRequestError } from "../log/request-log";

/**
 * Respuesta `problem+json` de un Route Handler (AC-OBS-03/11): un error de
 * negocio conserva su code/status; uno inesperado se vuelve 500 opaco,
 * logueado en UNA línea JSON con los IDs de la request. El `correlationId`
 * del body y de `x-correlation-id` es siempre el de la request.
 */
export function requestProblemResponse(input: {
  error: unknown;
  request: Request;
  instance: string;
  event: string;
  ids?: RequestIds;
  headers?: Record<string, string>;
}): Response {
  const ids = input.ids ?? requestIdsFromRequest(input.request);
  let target: AccesoError;
  if (input.error instanceof BusinessError) {
    target = input.error;
  } else {
    logRequestError({
      event: input.event,
      request: input.request,
      route: input.instance,
      ids,
      error: input.error,
    });
    target = new BusinessError(INTERNAL_ERROR, undefined, ids.correlationId);
  }
  const response = toProblemResponse(target, {
    instance: input.instance,
    correlationId: ids.correlationId,
    requestId: ids.requestId,
  });
  for (const [key, value] of Object.entries(input.headers ?? {})) {
    response.headers.set(key, value);
  }
  return response;
}

/** Alias explícito para bordes existentes que ya documentaban `toProblemResponse`. */
export const toProblemResponseForRequest = requestProblemResponse;

/** Adjunta `x-correlation-id` de la request a una respuesta de éxito. */
export function withRequestCorrelation(response: Response, request: Request): Response {
  const ids = requestIdsFromRequest(request);
  const headers = new Headers(response.headers);
  headers.set(CORRELATION_HEADER, ids.correlationId);
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

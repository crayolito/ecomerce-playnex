import { randomUUID } from "node:crypto";

export const CORRELATION_HEADER = "x-correlation-id";
export const REQUEST_ID_HEADER = "x-request-id";

/**
 * Allowlist estricta del header entrante (D3): no se refleja ni se loguea un valor
 * arbitrario (evita header/response splitting y envenenamiento de logs).
 */
const REQUEST_ID_RE = /^[A-Za-z0-9._:-]{8,128}$/;

export function newCorrelationId(): string {
  return randomUUID();
}

export function newRequestId(): string {
  return randomUUID();
}

export function isValidCorrelationId(value: string | null | undefined): value is string {
  return typeof value === "string" && REQUEST_ID_RE.test(value);
}

/** Preserva un `correlationId` entrante válido; si falta o es inválido genera uno nuevo. */
export function resolveCorrelationId(value: string | null | undefined): string {
  return isValidCorrelationId(value) ? value : newCorrelationId();
}

/** Un `requestId` heredado (p. ej. el que pasó el proxy) se conserva solo si es válido. */
export function resolveRequestId(value: string | null | undefined): string {
  return isValidCorrelationId(value) ? value : newRequestId();
}

export type RequestIds = {
  correlationId: string;
  requestId: string;
};

export type HeaderReader = (name: string) => string | null;

export function resolveRequestIdsFromHeaders(get: HeaderReader): RequestIds {
  return {
    correlationId: resolveCorrelationId(get(CORRELATION_HEADER)),
    requestId: resolveRequestId(get(REQUEST_ID_HEADER)),
  };
}

export function requestIdsFromRequest(request: {
  headers: { get(name: string): string | null };
}): RequestIds {
  return resolveRequestIdsFromHeaders((name) => request.headers.get(name));
}

import "server-only";
import type { AccesoError } from "../../../lib/errors/codes";
import { newCorrelationId } from "../../../lib/errors/correlation";
import { BusinessError } from "../../../lib/errors/problem";

export function isBusinessError(error: unknown, code?: string): error is BusinessError {
  return error instanceof BusinessError && (code === undefined || error.code === code);
}

/** Traduce un error de negocio al contrato `AccesoError` (código + correlación). */
export function toAccesoError(error: BusinessError): AccesoError {
  const out: AccesoError = {
    code: error.code,
    correlationId: error.correlationId,
    detail: error.detail,
  };
  if (error.fields && Object.keys(error.fields).length > 0) out.fields = error.fields;
  return out;
}

/**
 * Error inesperado: se loguea y se relanza (nunca se convierte en un default).
 * El borde (Action / Route Handler) decide si expone un genérico.
 */
export function rethrowUnexpected(error: unknown, context: string): never {
  console.error(
    JSON.stringify({
      level: "error",
      event: context,
      correlationId: newCorrelationId(),
      error: error instanceof Error ? error.message : String(error),
    }),
  );
  throw error;
}

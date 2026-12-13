import type { AccesoError } from "./codes";

export type ActionErrorShape = {
  ok: false;
  error: {
    code: string;
    correlationId: string;
    fields?: Record<string, string[]>;
    /** Solo en `RATE_LIMITED`: segundos hasta que se libere la ventana. */
    retryAfterSec?: number;
  };
};

export function toActionError(error: AccesoError): ActionErrorShape {
  const out: ActionErrorShape = {
    ok: false,
    error: { code: error.code, correlationId: error.correlationId },
  };
  if (error.fields && Object.keys(error.fields).length > 0) out.error.fields = error.fields;
  if (error.retryAfterSec !== undefined) out.error.retryAfterSec = error.retryAfterSec;
  return out;
}

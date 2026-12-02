import type { AccesoError } from "./codes";

export type ActionErrorShape = {
  ok: false;
  error: { code: string; correlationId: string; fields?: Record<string, string[]> };
};

export function toActionError(error: AccesoError): ActionErrorShape {
  const out: ActionErrorShape = {
    ok: false,
    error: { code: error.code, correlationId: error.correlationId },
  };
  if (error.fields && Object.keys(error.fields).length > 0) out.error.fields = error.fields;
  return out;
}

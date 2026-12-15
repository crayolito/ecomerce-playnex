import { ERROR_HTTP_STATUS, defaultTitleForCode, type AccesoError } from "./codes";
import { CORRELATION_HEADER, REQUEST_ID_HEADER, newCorrelationId } from "./correlation";

/** Error de negocio con `code` estable; el texto lo pone el cliente por catálogo. */
export class BusinessError extends Error implements AccesoError {
  readonly code: string;
  readonly correlationId: string;
  readonly detail: string;
  readonly fields?: Record<string, string[]>;
  /** Solo `RATE_LIMITED`: segundos para `Retry-After` (AC-SEG-3). */
  readonly retryAfterSec?: number;

  constructor(
    code: string,
    detail?: string,
    correlationId: string = newCorrelationId(),
    fields?: Record<string, string[]>,
    retryAfterSec?: number,
  ) {
    const title = defaultTitleForCode(code);
    super(detail ?? title);
    this.name = "BusinessError";
    this.code = code;
    this.correlationId = correlationId;
    this.detail = detail ?? title;
    if (fields && Object.keys(fields).length > 0) this.fields = fields;
    if (retryAfterSec !== undefined) this.retryAfterSec = retryAfterSec;
  }
}

export type ProblemDetails = {
  type: string;
  title: string;
  status: number;
  detail: string;
  instance?: string;
  code: string;
  correlationId: string;
  errors?: Array<{ field: string; code: string; message?: string }>;
};

const INTERNALS_RE = /(stack|password|dsn|database_url|token_hash|pg_|\.sql\b|node_modules)/i;

export function sanitizePublicText(text: string, fallback: string): string {
  const trimmed = text.trim();
  if (!trimmed || INTERNALS_RE.test(trimmed)) return fallback;
  return trimmed;
}

export function toProblemDetails(error: AccesoError, opts?: { instance?: string }): ProblemDetails {
  const status = ERROR_HTTP_STATUS[error.code] ?? 500;
  const title = sanitizePublicText(error.title ?? defaultTitleForCode(error.code), defaultTitleForCode(error.code));
  const detail = sanitizePublicText(error.detail ?? title, title);
  const body: ProblemDetails = {
    type: "about:blank", title, status, detail, code: error.code, correlationId: error.correlationId,
  };
  if (opts?.instance) body.instance = opts.instance;
  if (error.fields && Object.keys(error.fields).length > 0) {
    body.errors = Object.entries(error.fields).flatMap(([field, codes]) => codes.map((code) => ({ field, code })));
  }
  return body;
}

export function toProblemResponse(
  error: AccesoError,
  opts?: { instance?: string; requestId?: string; correlationId?: string },
): Response {
  const body = toProblemDetails(error, opts);
  if (opts?.correlationId) body.correlationId = opts.correlationId;
  const headers = new Headers({
    "Content-Type": "application/problem+json",
    [CORRELATION_HEADER]: body.correlationId,
  });
  if (opts?.requestId) headers.set(REQUEST_ID_HEADER, opts.requestId);
  if (error.code === "RATE_LIMITED" && typeof error.retryAfterSec === "number" && error.retryAfterSec >= 0) {
    headers.set("Retry-After", String(Math.ceil(error.retryAfterSec)));
  }
  return new Response(JSON.stringify(body), { status: body.status, headers });
}

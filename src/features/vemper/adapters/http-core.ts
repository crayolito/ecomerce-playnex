import { CORRELATION_HEADER, isValidCorrelationId } from "../../../lib/errors/correlation";
import type { ProviderRequestRecord } from "../data/provider-requests";
import {
  BACKOFF_MAX_ATTEMPTS,
  backoffDelayMs,
  classifyStatus,
  describeFailure,
  isRetryable,
  parseRetryAfterMs,
  timeoutFailure,
  type ProviderCall,
  type ProviderFailure,
} from "../domain/error-classification";

export type HttpProviderDeps = {
  fetchImpl?: (input: string, init: RequestInit) => Promise<Response>;
  random?: () => number;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
  onAttempt?: (record: ProviderRequestRecord) => void | Promise<void>;
  context?: { correlationId?: string | null; providerOrderId?: string | null };
};

export type HttpCallInput = {
  provider: string;
  method: "GET" | "POST";
  url: string;
  headers: () => Record<string, string>;
  body?: unknown;
  timeoutMs: number;
  deps?: HttpProviderDeps;
};

function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

/**
 * Extrae un código estable/legible del cuerpo de error del proveedor sin
 * propagar PII: `error.code`, `code`, `fields[0].reason`, `detail`, `message`.
 */
export function extractProviderErrorDetail(body: unknown): string | null {
  const record = asRecord(body);
  if (!record) return null;
  const error = asRecord(record.error);
  if (error && typeof error.code === "string" && error.code.trim()) return error.code.trim();
  if (typeof record.code === "string" && record.code.trim()) return record.code.trim();
  if (Array.isArray(record.fields)) {
    for (const field of record.fields) {
      const fieldRecord = asRecord(field);
      if (fieldRecord && typeof fieldRecord.reason === "string" && fieldRecord.reason.trim()) {
        return fieldRecord.reason.trim();
      }
    }
  }
  if (typeof record.detail === "string" && record.detail.trim()) return record.detail.trim();
  if (typeof record.message === "string" && record.message.trim()) return record.message.trim();
  return null;
}

/** Desenvuelve el sobre `{ data: ... }` de las APIs v1 (sin tocar la raíz). */
export function unwrapProviderData(body: unknown): unknown {
  const record = asRecord(body);
  if (record && "data" in record) return record.data;
  return body;
}

function safePath(url: string): string {
  try {
    const parsed = new URL(url);
    return `${parsed.pathname}${parsed.search}`;
  } catch {
    return "/";
  }
}

async function readResponseBody(response: Response): Promise<{
  raw: string;
  parsed: unknown;
  parseFailed: boolean;
}> {
  const raw = await response.text();
  if (!raw.trim()) return { raw, parsed: null, parseFailed: false };
  try {
    return { raw, parsed: JSON.parse(raw) as unknown, parseFailed: false };
  } catch {
    return { raw, parsed: null, parseFailed: true };
  }
}

/**
 * Ejecuta una llamada HTTP de proveedor con timeout, clasificación uniforme y
 * reintentos sólo para `429`, `5xx`, red y timeout (máx. 3 intentos). El log de
 * intentos (`provider_requests`) nunca incluye body ni cabeceras secretas.
 */
export async function sendProviderHttpCall<T>(input: HttpCallInput): Promise<ProviderCall<T>> {
  const deps = input.deps ?? {};
  const fetchImpl =
    deps.fetchImpl ?? ((url: string, init: RequestInit) => globalThis.fetch(url, init));
  const random = deps.random ?? Math.random;
  const sleep = deps.sleep ?? defaultSleep;
  const now = deps.now ?? Date.now;
  const path = safePath(input.url);
  const rawBody = input.body === undefined ? "" : JSON.stringify(input.body);
  const correlationId = (deps.context?.correlationId ?? "").trim();

  async function once(): Promise<{
    call: ProviderCall<T>;
    durationMs: number;
    status: number | null;
    error: string | null;
  }> {
    const startedAt = now();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), input.timeoutMs);
    try {
      const headers: Record<string, string> = {
        Accept: "application/json",
        ...input.headers(),
      };
      if (input.body !== undefined) headers["Content-Type"] = "application/json";
      if (isValidCorrelationId(correlationId)) headers[CORRELATION_HEADER] = correlationId;

      const response = await fetchImpl(input.url, {
        method: input.method,
        headers,
        body: input.body === undefined ? undefined : rawBody,
        signal: controller.signal,
        cache: "no-store",
      });
      const { parsed, parseFailed } = await readResponseBody(response);
      const durationMs = now() - startedAt;

      if (response.ok && !parseFailed) {
        return {
          call: { ok: true, status: response.status, body: unwrapProviderData(parsed) as T },
          durationMs,
          status: response.status,
          error: null,
        };
      }

      const failure: ProviderFailure =
        (response.ok && parseFailed
          ? null
          : classifyStatus(response.status, {
              detail: extractProviderErrorDetail(parsed),
              retryAfterMs: parseRetryAfterMs(response.headers.get("retry-after"), now()),
            })) ?? {
          ok: false,
          kind: "transient",
          status: response.status,
          detail: null,
          retryAfterMs: null,
        };
      return {
        call: failure,
        durationMs,
        status: response.status,
        error: describeFailure(failure),
      };
    } catch {
      const durationMs = now() - startedAt;
      const failure: ProviderFailure = controller.signal.aborted
        ? timeoutFailure()
        : { ok: false, kind: "transient", status: null, detail: null, retryAfterMs: null };
      return { call: failure, durationMs, status: null, error: describeFailure(failure) };
    } finally {
      clearTimeout(timer);
    }
  }

  let last: ProviderCall<T> = {
    ok: false,
    kind: "transient",
    status: null,
    detail: null,
    retryAfterMs: null,
  };
  for (let attempt = 1; attempt <= BACKOFF_MAX_ATTEMPTS; attempt++) {
    const result = await once();
    if (deps.onAttempt) {
      await deps.onAttempt({
        providerOrderId: deps.context?.providerOrderId ?? null,
        provider: input.provider,
        method: input.method,
        endpoint: path,
        statusCode: result.status,
        durationMs: result.durationMs,
        correlationId: correlationId || null,
        error: result.error,
      });
    }
    if (result.call.ok) return result.call;
    last = result.call;
    if (!isRetryable(last as ProviderFailure) || attempt === BACKOFF_MAX_ATTEMPTS) break;
    const delay =
      last.retryAfterMs !== null
        ? Math.max(backoffDelayMs(attempt, random), last.retryAfterMs)
        : backoffDelayMs(attempt, random);
    await sleep(Math.max(0, delay));
  }
  return last;
}

export function providerFailure(
  kind: ProviderFailure["kind"],
  status: number | null = null,
  detail: string | null = null,
): ProviderFailure {
  return { ok: false, kind, status, detail, retryAfterMs: null };
}

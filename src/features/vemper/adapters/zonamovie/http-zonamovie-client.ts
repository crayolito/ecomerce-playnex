import "server-only";

import {
  CORRELATION_HEADER,
  isValidCorrelationId,
} from "../../../../lib/errors/correlation";
import type { ProviderRequestRecord } from "../../data/provider-requests";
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
} from "../../domain/error-classification";
import type {
  ZonaMovieClient,
  ZonaMovieLineQuery,
} from "../../ports/zonamovie-client";

/**
 * Adapter HTTP de ZonaMovie (`X-API-Key`, créditos, sin webhooks).
 * La llamada externa ocurre FUERA de toda TX (INV-1); este módulo no toca la BD:
 * emite un registro por intento y la capa de datos lo persiste.
 */

export const ZONAMOVIE_PROVIDER = "zonamovie";
export const DEFAULT_TIMEOUT_MS = 10_000;
/**
 * Espaciado mínimo entre requests al proveedor (throttle propio). El límite real
 * de la clave es por minuto y no viene en la respuesta; 250 ms (4 req/s) queda
 * deliberadamente por debajo y el operador lo ajusta con `ZONAMOVIE_MIN_INTERVAL_MS`.
 */
export const DEFAULT_MIN_INTERVAL_MS = 250;
const MAX_MIN_INTERVAL_MS = 10_000;
const MAX_LINE_PAGE_SIZE = 200;

export type ZonaMovieConfig = {
  baseUrl: string;
  apiKey: string;
  timeoutMs: number;
  /** Espaciado mínimo entre requests; `0` desactiva el throttle (default 250). */
  minIntervalMs?: number;
};

/**
 * Config desde env. `null` = falta configuración → el cliente responde `config`
 * sin llamada externa (Z1.4: FULFILLMENT_NOT_CONFIGURED, nunca se cobra).
 */
export function readZonaMovieConfig(
  env: Record<string, string | undefined> = process.env,
): ZonaMovieConfig | null {
  const apiKey = (env.ZONAMOVIE_API_KEY ?? "").trim();
  const baseUrl = (env.ZONAMOVIE_API_BASE_URL ?? "").trim();
  if (!apiKey || !baseUrl) return null;
  try {
    if (new URL(baseUrl).protocol !== "https:") return null;
  } catch {
    return null;
  }
  const rawTimeout = Number(env.ZONAMOVIE_HTTP_TIMEOUT_MS);
  const timeoutMs =
    Number.isFinite(rawTimeout) && rawTimeout > 0 ? rawTimeout : DEFAULT_TIMEOUT_MS;
  const rawInterval = Number(env.ZONAMOVIE_MIN_INTERVAL_MS);
  const minIntervalMs =
    env.ZONAMOVIE_MIN_INTERVAL_MS !== undefined && Number.isFinite(rawInterval) && rawInterval >= 0
      ? Math.min(MAX_MIN_INTERVAL_MS, Math.floor(rawInterval))
      : DEFAULT_MIN_INTERVAL_MS;
  return { baseUrl: baseUrl.replace(/\/+$/, ""), apiKey, timeoutMs, minIntervalMs };
}

export type FetchLike = (input: string, init: RequestInit) => Promise<Response>;

export type ZonaMovieClientOptions = {
  config?: ZonaMovieConfig | null;
  fetchImpl?: FetchLike;
  /** Un registro por intento HTTP; la capa de datos decide dónde escribirlo. */
  onAttempt?: (record: ProviderRequestRecord) => void | Promise<void>;
  /** Contexto del job (orden/correlación) para los registros de lectura. */
  context?: { correlationId?: string | null; providerOrderId?: string | null };
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
  random?: () => number;
};

type CallSpec = {
  method: "GET" | "POST";
  path: string;
  query?: URLSearchParams;
  body?: unknown;
  idempotencyKey?: string;
  correlationId?: string | null;
  retry?: boolean;
};

const defaultSleep = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms));

export function createZonaMovieClient(
  options: ZonaMovieClientOptions = {},
): ZonaMovieClient {
  const config = options.config === undefined ? readZonaMovieConfig() : options.config;
  const fetchImpl: FetchLike =
    options.fetchImpl ?? ((input, init) => globalThis.fetch(input, init));
  const sleep = options.sleep ?? defaultSleep;
  const now = options.now ?? Date.now;
  const random = options.random ?? Math.random;
  const context = options.context ?? {};
  const minIntervalMs = config?.minIntervalMs ?? DEFAULT_MIN_INTERVAL_MS;
  let lastCallStartedAt: number | null = null;

  /**
   * Throttle propio: espera lo que falte para respetar `minIntervalMs` entre el
   * inicio de una request y la siguiente (incluye reintentos de la misma llamada).
   */
  async function throttle(): Promise<void> {
    if (minIntervalMs <= 0 || lastCallStartedAt === null) return;
    const wait = minIntervalMs - (now() - lastCallStartedAt);
    if (wait > 0) await sleep(wait);
  }

  function endpoint(spec: CallSpec): string {
    const query = spec.query?.toString();
    return query ? `${spec.path}?${query}` : spec.path;
  }

  async function once(spec: CallSpec): Promise<{
    call: ProviderCall<unknown>;
    durationMs: number;
    status: number | null;
    error: string | null;
  }> {
    const cfg = config;
    if (!cfg) {
      return {
        call: { ok: false, kind: "config", status: null, detail: null, retryAfterMs: null },
        durationMs: 0,
        status: null,
        error: "config",
      };
    }

    const startedAt = now();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), cfg.timeoutMs);
    const headers: Record<string, string> = {
      Accept: "application/json",
      "X-API-Key": cfg.apiKey,
    };
    if (spec.body !== undefined) headers["Content-Type"] = "application/json";
    if (spec.idempotencyKey) headers["Idempotency-Key"] = spec.idempotencyKey;
    // D9: correlación saliente solo si hay un id válido en contexto; nunca se inventa.
    const correlationId = (spec.correlationId ?? context.correlationId ?? "").trim();
    if (isValidCorrelationId(correlationId)) {
      headers[CORRELATION_HEADER] = correlationId;
    }

    try {
      const response = await fetchImpl(`${cfg.baseUrl}${endpoint(spec)}`, {
        method: spec.method,
        headers,
        body: spec.body === undefined ? undefined : JSON.stringify(spec.body),
        signal: controller.signal,
        cache: "no-store",
      });
      const text = await response.text();
      let parsed: unknown = null;
      let parseFailed = false;
      if (text.trim()) {
        try {
          parsed = JSON.parse(text) as unknown;
        } catch {
          parseFailed = true;
        }
      }

      const durationMs = now() - startedAt;
      if (response.ok && !parseFailed) {
        return {
          call: { ok: true, status: response.status, body: parsed },
          durationMs,
          status: response.status,
          error: null,
        };
      }

      // 2xx con JSON roto: respuesta ambigua → reintentable, nunca "ok".
      const classified = classifyStatus(response.status, {
        detail: detailOf(parsed),
        retryAfterMs: parseRetryAfterMs(response.headers.get("retry-after"), now()),
      });
      const failure: ProviderFailure = classified ?? {
        ok: false,
        kind: "transient",
        status: response.status,
        detail: null,
        retryAfterMs: null,
      };

      return { call: failure, durationMs, status: response.status, error: describeFailure(failure) };
    } catch {
      const durationMs = now() - startedAt;
      // Abortado por nuestro timer = timeout; cualquier otro fallo de red/transporte
      // es transitorio y reintentable (no hay status que clasificar).
      const failure: ProviderFailure = controller.signal.aborted
        ? timeoutFailure()
        : { ok: false, kind: "transient", status: null, detail: null, retryAfterMs: null };
      return { call: failure, durationMs, status: null, error: describeFailure(failure) };
    } finally {
      clearTimeout(timer);
    }
  }

  async function call(spec: CallSpec): Promise<ProviderCall<unknown>> {
    const maxAttempts = spec.retry === false ? 1 : BACKOFF_MAX_ATTEMPTS;
    let last: ProviderFailure = {
      ok: false,
      kind: "transient",
      status: null,
      detail: null,
      retryAfterMs: null,
    };

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      await throttle();
      lastCallStartedAt = now();
      const result = await once(spec);
      if (options.onAttempt) {
        await options.onAttempt({
          providerOrderId: context.providerOrderId ?? null,
          provider: ZONAMOVIE_PROVIDER,
          method: spec.method,
          endpoint: endpoint(spec),
          statusCode: result.status,
          durationMs: result.durationMs,
          correlationId: spec.correlationId ?? context.correlationId ?? null,
          error: result.error,
        });
      }
      if (result.call.ok) return result.call;
      last = result.call;
      if (!isRetryable(last) || attempt === maxAttempts) break;
      const backoff = backoffDelayMs(attempt, random);
      const wait = Math.max(backoff, last.retryAfterMs ?? 0);
      await sleep(wait);
    }
    return last;
  }

  function queryFor(input: ZonaMovieLineQuery = {}): URLSearchParams {
    const query = new URLSearchParams();
    if (input.page !== undefined) query.set("page", String(Math.max(1, input.page)));
    if (input.perPage !== undefined) {
      query.set("per_page", String(Math.min(MAX_LINE_PAGE_SIZE, Math.max(1, input.perPage))));
    }
    if (input.status) query.set("status", input.status);
    if (input.expiringDays !== undefined) query.set("expiring_days", String(input.expiringDays));
    if (input.username) query.set("username", input.username);
    if (input.ownerId) query.set("owner_id", input.ownerId);
    return query;
  }

  return {
    me: () => call({ method: "GET", path: "/me" }),
    credits: () => call({ method: "GET", path: "/credits" }),
    plans: () => call({ method: "GET", path: "/plans" }),
    lines: (query) => call({ method: "GET", path: "/lines", query: queryFor(query) }),
    line: (id, lineOptions) =>
      call({
        method: "GET",
        path: `/lines/${encodeURIComponent(id)}`,
        query:
          lineOptions?.credentials === false
            ? new URLSearchParams({ credentials: "false" })
            : undefined,
      }),
    createLine: (input) =>
      call({
        method: "POST",
        path: "/lines",
        body: {
          plan_id: input.planId,
          notes: input.notes,
          ...(input.bouquetIds ? { bouquet_ids: input.bouquetIds } : {}),
        },
        idempotencyKey: input.idempotencyKey,
        correlationId: input.correlationId,
      }),
  };
}

/** `detail` del proveedor (documentado); se usa para clasificar, nunca se persiste. */
function detailOf(body: unknown): string | null {
  if (typeof body !== "object" || body === null) return null;
  const detail = (body as { detail?: unknown }).detail;
  return typeof detail === "string" ? detail : null;
}

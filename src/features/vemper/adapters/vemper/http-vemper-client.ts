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
} from "../../domain/error-classification";
import type {
  VemperClient,
  VemperCreateOrderInput,
  VemperProductQuery,
} from "../../ports/vemper-client";

/**
 * Adapter HTTP de Vemper (`X-API-Key` + `X-Secret-Key`, USD, webhook + polling).
 * La llamada externa ocurre FUERA de toda TX (INV-1); este módulo no toca la BD:
 * emite un registro por intento y la capa de datos lo persiste.
 *
 * El cuerpo exitoso viene envuelto en `{ data: … }` (API real, §2/§9.1): se
 * desenvuelve acá y jamás se lee la raíz, que es donde la doc mentía.
 */

export const VEMPER_PROVIDER = "vemper";
export const DEFAULT_TIMEOUT_MS = 10_000;
export const DEFAULT_CONNECT_TIMEOUT_MS = 5_000;

export type VemperConfig = {
  baseUrl: string;
  apiKey: string;
  secretKey: string;
  /** Timeout total de la llamada (headers + cuerpo). */
  timeoutMs: number;
  /** Timeout para obtener headers; el cuerpo restante lo cubre `timeoutMs`. */
  connectTimeoutMs: number;
};

/**
 * Config desde env. `null` = falta alguna de las **dos** llaves o la base no es
 * HTTPS → el cliente responde `config` sin llamar a la red (con una sola llave
 * el proveedor cobraría un 401, y no se llama).
 */
export function readVemperConfig(
  env: Record<string, string | undefined> = process.env,
): VemperConfig | null {
  const apiKey = (env.VEMPER_API_KEY ?? "").trim();
  const secretKey = (env.VEMPER_SECRET_KEY ?? "").trim();
  const baseUrl = (env.VEMPER_API_BASE_URL ?? "").trim();
  if (!apiKey || !secretKey || !baseUrl) return null;
  try {
    if (new URL(baseUrl).protocol !== "https:") return null;
  } catch {
    return null;
  }
  return {
    baseUrl: baseUrl.replace(/\/+$/, ""),
    apiKey,
    secretKey,
    timeoutMs: positiveOrDefault(env.VEMPER_HTTP_TIMEOUT_MS, DEFAULT_TIMEOUT_MS),
    connectTimeoutMs: positiveOrDefault(
      env.VEMPER_HTTP_CONNECT_TIMEOUT_MS,
      DEFAULT_CONNECT_TIMEOUT_MS,
    ),
  };
}

function positiveOrDefault(raw: string | undefined, fallback: number): number {
  const value = Number(raw);
  return Number.isFinite(value) && value > 0 ? value : fallback;
}

export type FetchLike = (input: string, init: RequestInit) => Promise<Response>;

export type VemperClientOptions = {
  config?: VemperConfig | null;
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
  correlationId: string | null;
};

const defaultSleep = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms));

export function createVemperClient(
  options: VemperClientOptions = {},
): VemperClient {
  const config = options.config === undefined ? readVemperConfig() : options.config;
  const fetchImpl: FetchLike =
    options.fetchImpl ?? ((input, init) => globalThis.fetch(input, init));
  const sleep = options.sleep ?? defaultSleep;
  const now = options.now ?? Date.now;
  const random = options.random ?? Math.random;
  const context = options.context ?? {};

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
    const connectTimer = setTimeout(() => controller.abort(), cfg.connectTimeoutMs);
    const totalTimer = setTimeout(() => controller.abort(), cfg.timeoutMs);
    const headers: Record<string, string> = {
      Accept: "application/json",
      "X-API-Key": cfg.apiKey,
      "X-Secret-Key": cfg.secretKey,
    };
    if (spec.body !== undefined) headers["Content-Type"] = "application/json";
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
      // Headers a la vista: la conexión ya se estableció; resta el timeout total.
      clearTimeout(connectTimer);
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
      const payload = response.ok && !parseFailed ? unwrapData(parsed) : null;
      if (payload?.ok) {
        return {
          call: { ok: true, status: response.status, body: payload.data },
          durationMs,
          status: response.status,
          error: null,
        };
      }

      // 2xx con JSON roto o sin `data`: respuesta ambigua → reintentable, nunca "ok".
      const classified =
        response.ok && !parseFailed
          ? null
          : classifyStatus(response.status, {
              detail: detailOf(parsed),
              retryAfterMs: parseRetryAfterMs(response.headers.get("retry-after"), now()),
            });
      const failure = classified ?? {
        ok: false as const,
        kind: "transient" as const,
        status: response.status,
        detail: null,
        retryAfterMs: null,
      };

      return { call: failure, durationMs, status: response.status, error: describeFailure(failure) };
    } catch {
      const durationMs = now() - startedAt;
      // Abortado por nuestros timers = timeout; cualquier otro fallo de red es
      // transitorio y reintentable (no hay status que clasificar).
      const failure = controller.signal.aborted
        ? timeoutFailure()
        : { ok: false as const, kind: "transient" as const, status: null, detail: null, retryAfterMs: null };
      return { call: failure, durationMs, status: null, error: describeFailure(failure) };
    } finally {
      clearTimeout(connectTimer);
      clearTimeout(totalTimer);
    }
  }

  async function call(spec: CallSpec): Promise<ProviderCall<unknown>> {
    let last: ProviderCall<unknown> = {
      ok: false,
      kind: "transient",
      status: null,
      detail: null,
      retryAfterMs: null,
    };

    for (let attempt = 1; attempt <= BACKOFF_MAX_ATTEMPTS; attempt++) {
      const result = await once(spec);
      if (options.onAttempt) {
        await options.onAttempt({
          providerOrderId: context.providerOrderId ?? null,
          provider: VEMPER_PROVIDER,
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
      if (!isRetryable(last) || attempt === BACKOFF_MAX_ATTEMPTS) break;
      const backoff = backoffDelayMs(attempt, random);
      await sleep(Math.max(backoff, last.retryAfterMs ?? 0));
    }
    return last;
  }

  function productQuery(query: VemperProductQuery | undefined): URLSearchParams | undefined {
    if (!query) return undefined;
    // Ambos o ninguno: con uno solo el proveedor ignora la paginación (§4.1).
    return new URLSearchParams({ page: String(query.page), limit: String(query.limit) });
  }

  return {
    getBalance: () => call({ method: "GET", path: "/balance", correlationId: context.correlationId ?? null }),
    listProducts: (query) =>
      call({
        method: "GET",
        path: "/products",
        query: productQuery(query),
        correlationId: context.correlationId ?? null,
      }),
    listCategories: () =>
      call({ method: "GET", path: "/categories", correlationId: context.correlationId ?? null }),
    createOrder: (input: VemperCreateOrderInput) =>
      call({
        method: "POST",
        path: "/orders",
        // Mismo `order_id` en cada reintento: es la clave de idempotencia del proveedor.
        body: {
          order_id: input.orderId,
          products: input.products.map((product) => ({
            price_id: product.priceId,
            quantity: product.quantity,
            ...(product.additionalFields
              ? { additional_fields: product.additionalFields }
              : {}),
          })),
        },
        correlationId: input.correlationId,
      }),
    getOrder: (orderId) =>
      call({
        method: "GET",
        path: `/orders/${encodeURIComponent(orderId)}`,
        correlationId: context.correlationId ?? null,
      }),
  };
}

/** Sobre `{ data }` → payload. Sin `data` la 2xx es ambigua: nunca se lee la raíz. */
function unwrapData(parsed: unknown): { ok: true; data: unknown } | { ok: false } {
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    return { ok: false };
  }
  if (!Object.hasOwn(parsed, "data")) return { ok: false };
  return { ok: true, data: (parsed as { data: unknown }).data };
}

/** `error.message` (o `error.code`) del proveedor: se usa para clasificar, nunca se persiste. */
function detailOf(body: unknown): string | null {
  if (typeof body !== "object" || body === null) return null;
  const error = (body as { error?: unknown }).error;
  if (typeof error !== "object" || error === null) return null;
  const { message, code } = error as { message?: unknown; code?: unknown };
  if (typeof message === "string") return message;
  return typeof code === "string" ? code : null;
}

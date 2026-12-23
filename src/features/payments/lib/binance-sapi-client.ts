import "server-only";
import { createHmac } from "node:crypto";
import type { BinanceSapiConfig } from "./binance-sapi-config";

/**
 * Cliente GET /sapi/v1/pay/transactions (Get Pay Trade History).
 * Firmado con HMAC-SHA256 del query string; la API key viaja solo en el header.
 * La respuesta se valida con allowlist defensiva: nunca se asume el shape.
 */

export type BinanceSapiTransaction = {
  transactionId: string;
  transactionTime: number;
  /** Decimal string tal como lo devuelve Binance (positivo = ingreso). */
  amount: string;
  currency: string;
  note: string | null;
  orderId: string | null;
  orderType: string | null;
};

export type BinanceSapiPage = {
  transactions: BinanceSapiTransaction[];
  rawCount: number;
  invalidCount: number;
};

export type BinanceSapiErrorKind =
  | "timeout"
  | "network"
  | "http"
  | "api"
  | "invalid_response";

export class BinanceSapiError extends Error {
  readonly kind: BinanceSapiErrorKind;
  readonly status: number | null;
  readonly retryAfterSeconds: number | null;
  readonly apiCode: string | null;

  constructor(
    kind: BinanceSapiErrorKind,
    message: string,
    extra?: {
      status?: number | null;
      retryAfterSeconds?: number | null;
      apiCode?: string | null;
    },
  ) {
    super(message);
    this.name = "BinanceSapiError";
    this.kind = kind;
    this.status = extra?.status ?? null;
    this.retryAfterSeconds = extra?.retryAfterSeconds ?? null;
    this.apiCode = extra?.apiCode ?? null;
  }
}

export type BinanceSapiClock = { now(): Date };

export type BinanceSapiGetTransactionsInput = {
  startTime: number;
  endTime: number;
  limit?: number;
};

export type BinanceSapiClient = {
  getPayTransactions(
    input: BinanceSapiGetTransactionsInput,
  ): Promise<BinanceSapiPage>;
};

const MAX_RANGE_MS = 90 * 24 * 60 * 60 * 1000;
const DEFAULT_RECV_WINDOW_MS = 10_000;
const MAX_LIMIT = 100;

/** Firma HMAC-SHA256 hex del query string exacto (sin `signature`). */
export function signBinanceSapiQuery(secret: string, queryString: string): string {
  return createHmac("sha256", secret).update(queryString, "utf8").digest("hex");
}

function isSafePositiveInt(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isSafeInteger(value) &&
    value > 0
  );
}

function parseTransactionTime(value: unknown): number | null {
  if (isSafePositiveInt(value)) return value;
  if (typeof value === "string" && /^\d{1,16}$/.test(value)) {
    const parsed = Number(value);
    return isSafePositiveInt(parsed) ? parsed : null;
  }
  return null;
}

function parseId(value: unknown, maxLength: number): string | null {
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (trimmed.length === 0 || trimmed.length > maxLength) return null;
    return trimmed;
  }
  if (typeof value === "number" && Number.isSafeInteger(value) && value >= 0) {
    const text = String(value);
    return text.length <= maxLength ? text : null;
  }
  return null;
}

function parseOptionalId(value: unknown, maxLength: number): string | null {
  if (value === undefined || value === null) return null;
  return parseId(value, maxLength);
}

const AMOUNT_RE = /^-?\d+(?:\.\d{1,8})?$/;

function parseAmount(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (trimmed.length === 0 || trimmed.length > 32) return null;
  if (!AMOUNT_RE.test(trimmed)) return null;
  return trimmed;
}

function parseCurrency(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!/^[A-Z0-9]{2,12}$/.test(trimmed)) return null;
  return trimmed;
}

function parseOptionalNote(value: unknown): { ok: boolean; note: string | null } {
  if (value === undefined || value === null) return { ok: true, note: null };
  if (typeof value !== "string") return { ok: false, note: null };
  if (value.length > 512) return { ok: false, note: null };
  const trimmed = value.trim();
  return { ok: true, note: trimmed.length > 0 ? trimmed : null };
}

function parseOptionalLabel(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed.slice(0, 64) : null;
}

export function parseBinanceSapiTransaction(
  raw: unknown,
): BinanceSapiTransaction | null {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return null;
  const item = raw as Record<string, unknown>;

  const transactionId = parseId(item.transactionId, 128);
  if (!transactionId) return null;
  const transactionTime = parseTransactionTime(item.transactionTime);
  if (transactionTime === null) return null;
  const amount = parseAmount(item.amount);
  if (!amount) return null;
  const currency = parseCurrency(item.currency);
  if (!currency) return null;
  const note = parseOptionalNote(item.note);
  if (!note.ok) return null;

  return {
    transactionId,
    transactionTime,
    amount,
    currency,
    note: note.note,
    orderId: parseOptionalId(item.orderId, 128),
    orderType: parseOptionalLabel(item.orderType),
  };
}

export function parseBinanceSapiPage(payload: unknown): BinanceSapiPage {
  if (typeof payload !== "object" || payload === null || Array.isArray(payload)) {
    throw new BinanceSapiError("invalid_response", "respuesta SAPI no es un objeto");
  }
  const obj = payload as Record<string, unknown>;
  const apiCode = typeof obj.code === "string" ? obj.code : null;
  if (apiCode !== "000000") {
    throw new BinanceSapiError("api", "Binance SAPI devolvió un código de error", {
      apiCode: apiCode && /^-?\d{1,8}$/.test(apiCode) ? apiCode : null,
    });
  }
  if (obj.success === false) {
    throw new BinanceSapiError("invalid_response", "respuesta SAPI con success=false");
  }
  if (!Array.isArray(obj.data)) {
    throw new BinanceSapiError("invalid_response", "respuesta SAPI sin arreglo data");
  }

  const transactions: BinanceSapiTransaction[] = [];
  let invalidCount = 0;
  for (const raw of obj.data) {
    const parsed = parseBinanceSapiTransaction(raw);
    if (parsed) transactions.push(parsed);
    else invalidCount += 1;
  }
  return { transactions, rawCount: obj.data.length, invalidCount };
}

function parseRetryAfter(header: string | null): number | null {
  if (!header) return null;
  const trimmed = header.trim();
  if (!/^\d{1,6}$/.test(trimmed)) return null;
  const seconds = Number(trimmed);
  return seconds > 0 ? seconds : null;
}

function buildSignedUrl(
  config: BinanceSapiConfig,
  input: {
    startTime: number;
    endTime: number;
    limit: number;
    timestamp: number;
  },
): string {
  const query = [
    `startTime=${input.startTime}`,
    `endTime=${input.endTime}`,
    `limit=${input.limit}`,
    `recvWindow=${DEFAULT_RECV_WINDOW_MS}`,
    `timestamp=${input.timestamp}`,
  ].join("&");
  const signature = signBinanceSapiQuery(config.apiSecret, query);
  return `${config.baseUrl}/sapi/v1/pay/transactions?${query}&signature=${signature}`;
}

export function createBinanceSapiClient(
  config: BinanceSapiConfig,
  opts?: {
    fetchImpl?: typeof fetch;
    clock?: BinanceSapiClock;
  },
): BinanceSapiClient {
  const fetchImpl = opts?.fetchImpl ?? globalThis.fetch;
  const clock = opts?.clock ?? { now: () => new Date() };

  return {
    async getPayTransactions(input) {
      const limit = input.limit ?? MAX_LIMIT;
      if (
        !isSafePositiveInt(input.startTime) ||
        !isSafePositiveInt(input.endTime) ||
        !Number.isInteger(limit) ||
        limit < 1 ||
        limit > MAX_LIMIT
      ) {
        throw new Error("invalid Binance SAPI query parameters");
      }
      if (input.endTime < input.startTime) {
        throw new Error("invalid Binance SAPI time range");
      }
      if (input.endTime - input.startTime > MAX_RANGE_MS) {
        throw new Error("Binance SAPI range exceeds 90 days");
      }

      const timestamp = clock.now().getTime();
      if (!isSafePositiveInt(timestamp)) {
        throw new Error("invalid clock");
      }
      const url = buildSignedUrl(config, {
        startTime: input.startTime,
        endTime: input.endTime,
        limit,
        timestamp,
      });

      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), config.timeoutMs);
      try {
        let response: Response;
        try {
          response = await fetchImpl(url, {
            method: "GET",
            headers: {
              "X-MBX-APIKEY": config.apiKey,
              accept: "application/json",
            },
            signal: controller.signal,
            cache: "no-store",
          });
        } catch {
          if (controller.signal.aborted) {
            throw new BinanceSapiError("timeout", "Binance SAPI timeout");
          }
          throw new BinanceSapiError("network", "Binance SAPI error de red");
        }

        if (!response.ok) {
          const retryAfterSeconds = parseRetryAfter(
            response.headers.get("retry-after"),
          );
          // No se incluye la URL (lleva firma) ni el cuerpo crudo en el error.
          throw new BinanceSapiError(
            "http",
            `Binance SAPI HTTP ${response.status}`,
            {
              status: response.status,
              ...(retryAfterSeconds !== null ? { retryAfterSeconds } : {}),
            },
          );
        }

        let payload: unknown;
        try {
          payload = await response.json();
        } catch {
          if (controller.signal.aborted) {
            throw new BinanceSapiError("timeout", "Binance SAPI timeout");
          }
          throw new BinanceSapiError(
            "invalid_response",
            "Binance SAPI devolvió JSON inválido",
          );
        }
        return parseBinanceSapiPage(payload);
      } finally {
        clearTimeout(timer);
      }
    },
  };
}

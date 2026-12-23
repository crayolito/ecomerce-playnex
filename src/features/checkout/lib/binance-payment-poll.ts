import type { BinanceSyncState } from "./contract";
import {
  defaultDocument,
  defaultWindow,
  type PollDocumentLike,
  type PollWindowLike,
} from "./order-status-poller";

export type {
  BinanceSyncResultValue,
  BinanceSyncState,
  BinanceSyncSummary,
} from "./contract";

/**
 * Poll de verificación Binance SAPI (S8/S9): endpoint cada 10 s, tick inmediato
 * al montar y al volver visible/restaurar pestaña, descarte de respuestas viejas
 * y redirección única al pagarse. Lógica fuera de React para test con timers/fetch
 * inyectados.
 */

export const BINANCE_SYNC_POLL_INTERVAL_MS = 10_000;

export type BinanceSyncFetchResult = {
  data: BinanceSyncState | null;
  errorCode: string | null;
  correlationId: string | null;
};

export type BinanceSyncOutcome = BinanceSyncFetchResult & {
  manual: boolean;
};

async function readProblem(
  response: Response,
): Promise<{ errorCode: string; correlationId: string | null }> {
  try {
    const body = (await response.json()) as {
      code?: unknown;
      correlationId?: unknown;
    };
    return {
      errorCode:
        typeof body.code === "string" ? body.code : "UNKNOWN_ERROR",
      correlationId:
        typeof body.correlationId === "string" ? body.correlationId : null,
    };
  } catch {
    return { errorCode: "UNKNOWN_ERROR", correlationId: null };
  }
}

/** Una lectura del endpoint S8. Nunca lanza: el fallo queda como `errorCode`. */
export async function postBinanceSync(
  fetchImpl: typeof fetch,
  token: string,
  manual: boolean,
): Promise<BinanceSyncFetchResult> {
  try {
    const response = await fetchImpl(
      `/api/orders/${encodeURIComponent(token)}/binance/sync`,
      {
        method: "POST",
        cache: "no-store",
        headers: {
          "content-type": "application/json",
          accept: "application/json",
        },
        body: JSON.stringify({ manual }),
      },
    );
    if (!response.ok) {
      const problem = await readProblem(response);
      return { data: null, ...problem };
    }
    const payload = (await response.json()) as { data: BinanceSyncState };
    return { data: payload.data ?? null, errorCode: null, correlationId: null };
  } catch {
    return { data: null, errorCode: "NETWORK_ERROR", correlationId: null };
  }
}

export type BinancePaymentPollOptions = {
  token: string;
  fetchImpl: typeof fetch;
  onResult: (outcome: BinanceSyncOutcome) => void;
  onPaid: () => void;
  intervalMs?: number;
  /** Inyectables para test (por defecto `document`/`window` globales). */
  doc?: PollDocumentLike | null;
  win?: PollWindowLike | null;
  /** Inyectables para test (por defecto `setInterval`/`clearInterval` globales). */
  schedule?: (fn: () => void, ms: number) => unknown;
  cancel?: (handle: unknown) => void;
};

export type BinancePaymentPollController = {
  stop: () => void;
  verifyManual: () => Promise<BinanceSyncOutcome | null>;
};

const PAID_STATUSES = new Set(["paid", "fulfilling", "completed"]);

export function startBinancePaymentPoll(
  options: BinancePaymentPollOptions,
): BinancePaymentPollController {
  const intervalMs = options.intervalMs ?? BINANCE_SYNC_POLL_INTERVAL_MS;
  const schedule =
    options.schedule ?? ((fn: () => void, ms: number) => setInterval(fn, ms));
  const cancel =
    options.cancel ??
    ((handle: unknown) =>
      clearInterval(handle as ReturnType<typeof setInterval>));
  const doc = options.doc === undefined ? defaultDocument() : options.doc;
  const win = options.win === undefined ? defaultWindow() : options.win;

  let stopped = false;
  let redirected = false;
  let sequence = 0;
  let handle: unknown = null;

  const stop = () => {
    if (stopped) return;
    stopped = true;
    if (handle !== null) {
      cancel(handle);
      handle = null;
    }
    doc?.removeEventListener("visibilitychange", onVisibilityChange);
    win?.removeEventListener("pageshow", onPageShow);
  };

  const run = async (manual: boolean): Promise<BinanceSyncOutcome | null> => {
    if (stopped) return null;
    const tickSequence = ++sequence;
    const result = await postBinanceSync(options.fetchImpl, options.token, manual);
    if (stopped || tickSequence !== sequence) return null;
    const outcome: BinanceSyncOutcome = { ...result, manual };
    options.onResult(outcome);
    const status = result.data?.order.status;
    if (status && PAID_STATUSES.has(status) && !redirected) {
      redirected = true;
      stop();
      options.onPaid();
    }
    return outcome;
  };

  const onVisibilityChange = () => {
    if (stopped) return;
    if (doc?.visibilityState !== "visible") return;
    void run(false);
  };

  const onPageShow = () => {
    if (stopped) return;
    void run(false);
  };

  doc?.addEventListener("visibilitychange", onVisibilityChange);
  win?.addEventListener("pageshow", onPageShow);

  void run(false);
  handle = schedule(() => {
    void run(false);
  }, intervalMs);

  return {
    stop,
    verifyManual: () => run(true),
  };
}

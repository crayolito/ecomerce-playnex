import type { BinanceSyncResultValue } from "../../checkout/lib/contract";
import {
  defaultDocument,
  defaultWindow,
  type PollDocumentLike,
  type PollWindowLike,
} from "../../checkout/lib/order-status-poller";
import type { WalletTopupClientView } from "./wallet-topup-types";

/**
 * Poll de verificación de recarga Binance SAPI (S4/S5): endpoint cada 10 s,
 * tick inmediato al montar y al volver visible/restaurar pestaña, descarte de
 * respuestas viejas y detención al llegar a un estado final. Lógica fuera de
 * React para test con timers/fetch inyectados.
 */

export const WALLET_TOPUP_POLL_INTERVAL_MS = 10_000;

export type WalletTopupSyncSummary = {
  result: BinanceSyncResultValue;
  manual: boolean;
};

export type WalletTopupSyncData = {
  topup: WalletTopupClientView;
  binanceSync: WalletTopupSyncSummary;
};

export type WalletTopupSyncFetchResult = {
  data: WalletTopupSyncData | null;
  errorCode: string | null;
  correlationId: string | null;
};

export type WalletTopupSyncOutcome = WalletTopupSyncFetchResult & {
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
      errorCode: typeof body.code === "string" ? body.code : "UNKNOWN_ERROR",
      correlationId:
        typeof body.correlationId === "string" ? body.correlationId : null,
    };
  } catch {
    return { errorCode: "UNKNOWN_ERROR", correlationId: null };
  }
}

/** Una lectura del endpoint de recarga. Nunca lanza: el fallo queda como `errorCode`. */
export async function postWalletTopupSync(
  fetchImpl: typeof fetch,
  token: string,
  manual: boolean,
): Promise<WalletTopupSyncFetchResult> {
  try {
    const response = await fetchImpl(
      `/api/wallet/topups/${encodeURIComponent(token)}/binance/sync`,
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
    const payload = (await response.json()) as { data: WalletTopupSyncData };
    return { data: payload.data ?? null, errorCode: null, correlationId: null };
  } catch {
    return { data: null, errorCode: "NETWORK_ERROR", correlationId: null };
  }
}

const TERMINAL_STATUSES = new Set([
  "confirmed",
  "late_confirmed",
  "expired",
  "mismatch",
  "review",
  "rejected",
]);

const CONFIRMED_STATUSES = new Set(["confirmed", "late_confirmed"]);

export type WalletTopupPollOptions = {
  token: string;
  fetchImpl: typeof fetch;
  onResult: (outcome: WalletTopupSyncOutcome) => void;
  onConfirmed: () => void;
  intervalMs?: number;
  /** Inyectables para test (por defecto `document`/`window` globales). */
  doc?: PollDocumentLike | null;
  win?: PollWindowLike | null;
  /** Inyectables para test (por defecto `setInterval`/`clearInterval` globales). */
  schedule?: (fn: () => void, ms: number) => unknown;
  cancel?: (handle: unknown) => void;
};

export type WalletTopupPollController = {
  stop: () => void;
  verifyManual: () => Promise<WalletTopupSyncOutcome | null>;
};

export function startWalletTopupPoll(
  options: WalletTopupPollOptions,
): WalletTopupPollController {
  const intervalMs = options.intervalMs ?? WALLET_TOPUP_POLL_INTERVAL_MS;
  const schedule =
    options.schedule ?? ((fn: () => void, ms: number) => setInterval(fn, ms));
  const cancel =
    options.cancel ??
    ((handle: unknown) =>
      clearInterval(handle as ReturnType<typeof setInterval>));
  const doc = options.doc === undefined ? defaultDocument() : options.doc;
  const win = options.win === undefined ? defaultWindow() : options.win;

  let stopped = false;
  let confirmed = false;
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

  const run = async (manual: boolean): Promise<WalletTopupSyncOutcome | null> => {
    if (stopped) return null;
    const tickSequence = ++sequence;
    const result = await postWalletTopupSync(options.fetchImpl, options.token, manual);
    if (stopped || tickSequence !== sequence) return null;
    const outcome: WalletTopupSyncOutcome = { ...result, manual };
    options.onResult(outcome);
    const status = result.data?.topup.status;
    if (status && CONFIRMED_STATUSES.has(status) && !confirmed) {
      confirmed = true;
      stop();
      options.onConfirmed();
    } else if (status && TERMINAL_STATUSES.has(status)) {
      stop();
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

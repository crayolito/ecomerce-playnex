import {
  ORDER_POLL_INTERVAL_MS,
  startOrderStatusPoll,
  type PollDocumentLike,
  type PollWindowLike,
} from "./order-status-poller";

const PAID_STATUSES = new Set(["paid", "fulfilling", "completed"]);

export type QrOrderWatcherOptions = {
  token: string;
  initialOrderStatus: string;
  fetchImpl: typeof fetch;
  onOrderStatus: (status: string) => void;
  onPaid: () => void;
  doc?: PollDocumentLike | null;
  win?: PollWindowLike | null;
  schedule?: (fn: () => void, ms: number) => unknown;
  cancel?: (handle: unknown) => void;
};

/**
 * Poll del estado del pedido desde la pantalla QR (AC-R1-4): reutiliza el poller
 * extendido (visibilitychange/pageshow) y redirige una sola vez cuando el pago
 * queda confirmado (`paid`/`fulfilling`/`completed`).
 */
export function startQrOrderWatcher(options: QrOrderWatcherOptions): () => void {
  let redirected = false;
  let stopPoll: (() => void) | null = null;

  stopPoll = startOrderStatusPoll({
    token: options.token,
    fetchImpl: options.fetchImpl,
    intervalMs: ORDER_POLL_INTERVAL_MS,
    doc: options.doc,
    win: options.win,
    schedule: options.schedule,
    cancel: options.cancel,
    onResult: (result) => {
      const status = result.data?.order.status;
      if (!status) return;
      options.onOrderStatus(status);
      if (PAID_STATUSES.has(status) && !redirected) {
        redirected = true;
        stopPoll?.();
        options.onPaid();
      }
    },
  });

  return () => {
    stopPoll?.();
  };
}

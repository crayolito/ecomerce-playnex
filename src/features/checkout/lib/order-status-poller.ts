import type { OrderStateView } from "./contract";

/**
 * Poll del pedido cada 5 s (AC-SF-14). La lógica vive acá, fuera de React, para
 * poder probarla con `fetch` fake; el hook `use-order-status` solo la cablea.
 */

export const ORDER_POLL_INTERVAL_MS = 5000;

export type OrderStatusResult = {
  data: OrderStateView | null;
  errorCode: string | null;
};

/** Código del problem details; sin `code` string o body ilegible → UNKNOWN_ERROR. */
export async function readProblemCode(response: Response): Promise<string> {
  try {
    const body = (await response.json()) as { code?: unknown };
    return typeof body.code === "string" ? body.code : "UNKNOWN_ERROR";
  } catch {
    return "UNKNOWN_ERROR";
  }
}

/** Una lectura del pedido. Nunca lanza: el fallo queda como `errorCode`. */
export async function fetchOrderState(
  fetchImpl: typeof fetch,
  token: string,
): Promise<OrderStatusResult> {
  try {
    const response = await fetchImpl(
      `/api/orders/${encodeURIComponent(token)}`,
      { cache: "no-store", headers: { accept: "application/json" } },
    );
    if (!response.ok) {
      return { data: null, errorCode: await readProblemCode(response) };
    }
    const payload = (await response.json()) as { data: OrderStateView };
    return { data: payload.data, errorCode: null };
  } catch {
    return { data: null, errorCode: "NETWORK_ERROR" };
  }
}

type EventTargetLike = {
  addEventListener: (type: string, listener: (event: unknown) => void) => void;
  removeEventListener: (type: string, listener: (event: unknown) => void) => void;
};

export type PollDocumentLike = EventTargetLike & {
  visibilityState: string;
};

export type PollWindowLike = EventTargetLike;

export type OrderStatusPollOptions = {
  token: string;
  fetchImpl: typeof fetch;
  onResult: (result: OrderStatusResult) => void;
  intervalMs?: number;
  /** Inyectables para test (por defecto `document`/`window` globales). */
  doc?: PollDocumentLike | null;
  win?: PollWindowLike | null;
  /** Inyectables para test (por defecto `setInterval`/`clearInterval` globales). */
  schedule?: (fn: () => void, ms: number) => unknown;
  cancel?: (handle: unknown) => void;
};

export function defaultDocument(): PollDocumentLike | null {
  if (typeof document === "undefined") return null;
  return {
    get visibilityState() {
      return document.visibilityState;
    },
    addEventListener: (type, listener) =>
      document.addEventListener(type, listener as EventListener),
    removeEventListener: (type, listener) =>
      document.removeEventListener(type, listener as EventListener),
  };
}

export function defaultWindow(): PollWindowLike | null {
  if (typeof window === "undefined") return null;
  return {
    addEventListener: (type, listener) =>
      window.addEventListener(type, listener as EventListener),
    removeEventListener: (type, listener) =>
      window.removeEventListener(type, listener as EventListener),
  };
}

/**
 * Arranca el poll: primera lectura inmediata, luego cada `intervalMs`, más un tick
 * inmediato al volver la pestaña visible (`visibilitychange`) o al restaurarse
 * desde bfcache (`pageshow`). Una respuesta vieja de un tick lento se descarta.
 * Devuelve la función para detenerlo (desmontaje del componente).
 */
export function startOrderStatusPoll(options: OrderStatusPollOptions): () => void {
  const intervalMs = options.intervalMs ?? ORDER_POLL_INTERVAL_MS;
  const schedule =
    options.schedule ?? ((fn: () => void, ms: number) => setInterval(fn, ms));
  const cancel =
    options.cancel ??
    ((handle: unknown) =>
      clearInterval(handle as ReturnType<typeof setInterval>));
  const doc = options.doc === undefined ? defaultDocument() : options.doc;
  const win = options.win === undefined ? defaultWindow() : options.win;

  let stopped = false;
  let sequence = 0;

  const tick = async () => {
    if (stopped) return;
    const tickSequence = ++sequence;
    const result = await fetchOrderState(options.fetchImpl, options.token);
    if (stopped || tickSequence !== sequence) return;
    options.onResult(result);
  };

  const onVisibilityChange = () => {
    if (stopped) return;
    if (doc?.visibilityState !== "visible") return;
    void tick();
  };

  const onPageShow = () => {
    if (stopped) return;
    void tick();
  };

  doc?.addEventListener("visibilitychange", onVisibilityChange);
  win?.addEventListener("pageshow", onPageShow);

  void tick();
  const handle = schedule(() => {
    doTick();
  }, intervalMs);

  function doTick() {
    if (stopped) return;
    void tick();
  }

  return () => {
    stopped = true;
    cancel(handle);
    doc?.removeEventListener("visibilitychange", onVisibilityChange);
    win?.removeEventListener("pageshow", onPageShow);
  };
}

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
async function readProblemCode(response: Response): Promise<string> {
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

export type OrderStatusPollOptions = {
  token: string;
  fetchImpl: typeof fetch;
  onResult: (result: OrderStatusResult) => void;
  intervalMs?: number;
  /** Inyectables para test (por defecto `setInterval`/`clearInterval` globales). */
  schedule?: (fn: () => void, ms: number) => unknown;
  cancel?: (handle: unknown) => void;
};

/**
 * Arranca el poll: primera lectura inmediata y luego cada `intervalMs`.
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

  let stopped = false;
  const tick = async () => {
    const result = await fetchOrderState(options.fetchImpl, options.token);
    if (stopped) return;
    options.onResult(result);
  };

  void tick();
  const handle = schedule(() => {
    void tick();
  }, intervalMs);

  return () => {
    stopped = true;
    cancel(handle);
  };
}

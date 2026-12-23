/**
 * U6/T21 — poll del pedido cada 5 s (AC-SF-14). Se prueba el poller con `fetch` fake.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  ORDER_POLL_INTERVAL_MS,
  fetchOrderState,
  startOrderStatusPoll,
  type OrderStatusResult,
} from "../../src/features/checkout/lib/order-status-poller.ts";
import type { OrderStateView } from "../../src/features/checkout/lib/contract.ts";
import { ORDER_NOT_FOUND } from "../../src/lib/errors/codes.ts";

const state: OrderStateView = {
  order: {
    publicCode: "PNX-1",
    status: "paid",
    currency: "BOB",
    total: "12.50",
    displayTotal: "12.50",
    displayCurrency: "BOB",
    expiresAt: null,
    updatedAt: "2026-12-10T12:00:00.000Z",
  },
  payment: null,
  items: [],
};

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

test("el intervalo del poll es 5 s (AC-SF-14)", () => {
  assert.equal(ORDER_POLL_INTERVAL_MS, 5000);
});

test("fetchOrderState: 200 devuelve el estado y pega al endpoint del token", async () => {
  let url = "";
  const fetchImpl = (async (input: RequestInfo | URL) => {
    url = String(input);
    return jsonResponse({ data: state });
  }) as typeof fetch;

  const result = await fetchOrderState(fetchImpl, "tok/en");
  assert.deepEqual(result, { data: state, errorCode: null });
  assert.equal(url, "/api/orders/tok%2Fen");
});

test("fetchOrderState: problem details → código del servidor, sin datos", async () => {
  const fetchImpl = (async () =>
    jsonResponse({ code: ORDER_NOT_FOUND }, 404)) as typeof fetch;
  const result = await fetchOrderState(fetchImpl, "tok");
  assert.deepEqual(result, { data: null, errorCode: ORDER_NOT_FOUND });
});

test("fetchOrderState: red caída → NETWORK_ERROR, nunca lanza", async () => {
  const fetchImpl = (async () => {
    throw new Error("offline");
  }) as typeof fetch;
  const result = await fetchOrderState(fetchImpl, "tok");
  assert.deepEqual(result, { data: null, errorCode: "NETWORK_ERROR" });
});

test("fetchOrderState: problem details sin `code` string → UNKNOWN_ERROR", async () => {
  const fetchImpl = (async () =>
    jsonResponse({ code: 42 }, 500)) as typeof fetch;
  const result = await fetchOrderState(fetchImpl, "tok");
  assert.deepEqual(result, { data: null, errorCode: "UNKNOWN_ERROR" });

  const notJson = (async () => new Response("boom", { status: 502 })) as typeof fetch;
  const fallback = await fetchOrderState(notJson, "tok");
  assert.deepEqual(fallback, { data: null, errorCode: "UNKNOWN_ERROR" });
});

test("startOrderStatusPoll: lectura inmediata, luego cada intervalo, y se detiene", async () => {
  const results: OrderStatusResult[] = [];
  let ticks = 0;
  let intervalMs = 0;
  let stopped = false;

  const fetchImpl = (async () => jsonResponse({ data: state })) as typeof fetch;
  const stop = startOrderStatusPoll({
    token: "tok",
    fetchImpl,
    onResult: (result) => results.push(result),
    intervalMs: 1234,
    schedule: (handler, ms) => {
      intervalMs = ms;
      void handler; // el test dispara los ticks a mano
      ticks += 1;
      return 1;
    },
    cancel: () => {
      stopped = true;
    },
  });

  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(results.length, 1, "primera lectura inmediata");
  assert.equal(intervalMs, 1234);
  assert.equal(ticks, 1);

  stop();
  assert.equal(stopped, true);
});

test("startOrderStatusPoll: el tick programado vuelve a leer y usa defaults 5 s", async () => {
  const results: OrderStatusResult[] = [];
  const scheduled: (() => void)[] = [];
  const intervals: number[] = [];
  const cancelled: unknown[] = [];

  const originalSetInterval = globalThis.setInterval;
  const originalClearInterval = globalThis.clearInterval;
  globalThis.setInterval = ((fn: () => void, ms: number) => {
    scheduled.push(fn);
    intervals.push(ms);
    return 99 as unknown as ReturnType<typeof setInterval>;
  }) as unknown as typeof globalThis.setInterval;
  globalThis.clearInterval = ((handle: unknown) => {
    cancelled.push(handle);
  }) as unknown as typeof globalThis.clearInterval;

  try {
    const fetchImpl = (async () => jsonResponse({ data: state })) as typeof fetch;
    const stop = startOrderStatusPoll({
      token: "tok",
      fetchImpl,
      onResult: (result) => results.push(result),
    });
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(results.length, 1);
    assert.deepEqual(intervals, [ORDER_POLL_INTERVAL_MS]);

    scheduled[0]();
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(results.length, 2, "el intervalo dispara otra lectura");

    stop();
    assert.deepEqual(cancelled, [99]);
  } finally {
    globalThis.setInterval = originalSetInterval;
    globalThis.clearInterval = originalClearInterval;
  }
});

type FakeDoc = {
  visibilityState: string;
  listeners: Map<string, (event: unknown) => void>;
  addEventListener: (type: string, listener: (event: unknown) => void) => void;
  removeEventListener: (type: string, listener: (event: unknown) => void) => void;
};

type FakeWin = {
  listeners: Map<string, (event: unknown) => void>;
  addEventListener: (type: string, listener: (event: unknown) => void) => void;
  removeEventListener: (type: string, listener: (event: unknown) => void) => void;
};

function fakeWindowPair(): { doc: FakeDoc; win: FakeWin } {
  const docListeners = new Map<string, (event: unknown) => void>();
  const winListeners = new Map<string, (event: unknown) => void>();
  return {
    doc: {
      visibilityState: "hidden",
      listeners: docListeners,
      addEventListener: (type, listener) => {
        docListeners.set(type, listener);
      },
      removeEventListener: (type) => {
        docListeners.delete(type);
      },
    },
    win: {
      listeners: winListeners,
      addEventListener: (type, listener) => {
        winListeners.set(type, listener);
      },
      removeEventListener: (type) => {
        winListeners.delete(type);
      },
    },
  };
}

test("tick inmediato en visibilitychange visible y pageshow persisted, sin duplicar interval", async () => {
  const { doc, win } = fakeWindowPair();
  const results: OrderStatusResult[] = [];
  const intervals: number[] = [];
  const fetchImpl = (async () => jsonResponse({ data: state })) as typeof fetch;
  const stop = startOrderStatusPoll({
    token: "tok",
    fetchImpl,
    onResult: (result) => results.push(result),
    doc,
    win,
    schedule: (_handler, ms) => {
      intervals.push(ms);
      return 1;
    },
    cancel: () => {},
    intervalMs: ORDER_POLL_INTERVAL_MS,
  });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(results.length, 1, "tick inicial");
  assert.equal(intervals.length, 1, "un solo setInterval");
  assert.equal(intervals[0], ORDER_POLL_INTERVAL_MS);

  doc.visibilityState = "hidden";
  doc.listeners.get("visibilitychange")?.({});
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(results.length, 1, "hidden no dispara tick");

  doc.visibilityState = "visible";
  doc.listeners.get("visibilitychange")?.({});
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(results.length, 2, "visible dispara tick inmediato");

  win.listeners.get("pageshow")?.({ persisted: true });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(results.length, 3, "pageshow persisted dispara tick inmediato");
  assert.equal(intervals.length, 1, "no se duplica el interval");
  stop();
});

test("cleanup remueve listeners e interval", async () => {
  const { doc, win } = fakeWindowPair();
  let calls = 0;
  let cancelled = 0;
  const fetchImpl = (async () => {
    calls += 1;
    return jsonResponse({ data: state });
  }) as typeof fetch;
  let scheduled: () => void = () => {};
  const stop = startOrderStatusPoll({
    token: "tok",
    fetchImpl,
    onResult: () => {},
    doc,
    win,
    schedule: (fn) => {
      scheduled = fn;
      return 1;
    },
    cancel: () => {
      cancelled += 1;
    },
  });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(calls, 1);
  stop();
  assert.equal(cancelled, 1);
  assert.equal(doc.listeners.size, 0);
  assert.equal(win.listeners.size, 0);
  doc.visibilityState = "visible";
  doc.listeners.get("visibilitychange")?.({});
  win.listeners.get("pageshow")?.({ persisted: true });
  scheduled();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(calls, 1, "después de cleanup no hay más ticks");
});

test("intervalo se mantiene en 5000ms", () => {
  assert.equal(ORDER_POLL_INTERVAL_MS, 5000);
});

test("ignora respuesta obsoleta de tick anterior", async () => {
  const results: OrderStatusResult[] = [];
  let releaseFirst: () => void = () => {};
  let call = 0;
  let scheduled: () => void = () => {};
  const oldState: OrderStateView = {
    ...state,
    order: { ...state.order, status: "pending_payment", publicCode: "OLD" },
  };
  const newState: OrderStateView = {
    ...state,
    order: { ...state.order, status: "paid", publicCode: "NEW" },
  };
  const fetchImpl = (async () => {
    call += 1;
    if (call === 1) {
      await new Promise<void>((resolve) => {
        releaseFirst = resolve;
      });
      return jsonResponse({ data: oldState });
    }
    return jsonResponse({ data: newState });
  }) as typeof fetch;

  const stop = startOrderStatusPoll({
    token: "tok",
    fetchImpl,
    onResult: (result) => results.push(result),
    schedule: (fn) => {
      scheduled = fn;
      return 1;
    },
    cancel: () => {},
  });
  await new Promise((resolve) => setImmediate(resolve));
  scheduled();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(results.length, 1);
  assert.equal(results[0].data?.order.publicCode, "NEW");
  releaseFirst();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(results.length, 1, "la respuesta vieja se descarta");
  assert.equal(results[0].data?.order.publicCode, "NEW");
  stop();
});

test("error de red no cancela el poll", async () => {
  const results: OrderStatusResult[] = [];
  let call = 0;
  let cancellations = 0;
  let scheduled: () => void = () => {};
  const fetchImpl = (async () => {
    call += 1;
    if (call === 1) throw new Error("offline");
    return jsonResponse({ data: state });
  }) as typeof fetch;
  const stop = startOrderStatusPoll({
    token: "tok",
    fetchImpl,
    onResult: (result) => results.push(result),
    schedule: (fn) => {
      scheduled = fn;
      return 1;
    },
    cancel: () => {
      cancellations += 1;
    },
  });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(results[0]?.errorCode, "NETWORK_ERROR");
  scheduled();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(results.length, 2);
  assert.equal(results[1]?.data?.order.status, "paid");
  assert.equal(cancellations, 0);
  stop();
});

test("resultado tardío tras stop no llama a onResult", async () => {
  const results: OrderStatusResult[] = [];
  let release: () => void = () => {};
  const fetchImpl = (async () => {
    await new Promise<void>((resolve) => {
      release = resolve;
    });
    return jsonResponse({ data: state });
  }) as typeof fetch;

  const stop = startOrderStatusPoll({
    token: "tok",
    fetchImpl,
    onResult: (result) => results.push(result),
    schedule: () => 1,
    cancel: () => {},
  });

  stop();
  release();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(results.length, 0);
});

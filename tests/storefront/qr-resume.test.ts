/**
 * AC-R1-4 — QR hace poll con el mismo poller, redirige una sola vez al pagarse
 * y no redirige si sigue pendiente/expirado.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import {
  ORDER_POLL_INTERVAL_MS,
} from "../../src/features/checkout/lib/order-status-poller.ts";
import { startQrOrderWatcher } from "../../src/features/checkout/lib/qr-order-watcher.ts";
import type { OrderStateView } from "../../src/features/checkout/lib/contract.ts";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const read = (relativePath: string) => readFileSync(join(root, relativePath), "utf8");

function stateWithStatus(status: string): OrderStateView {
  return {
    order: {
      publicCode: "PNX-QR",
      status,
      currency: "BOB",
      total: "12.50",
      displayTotal: "12.50",
      displayCurrency: "BOB",
      expiresAt: "2026-12-15T12:20:00.000Z",
      updatedAt: "2026-12-15T12:00:00.000Z",
    },
    payment: null,
    items: [],
  };
}

function fakeTargets() {
  const docListeners = new Map<string, (event: unknown) => void>();
  const winListeners = new Map<string, (event: unknown) => void>();
  const doc = {
    visibilityState: "hidden" as string,
    addEventListener: (type: string, listener: (event: unknown) => void) => {
      docListeners.set(type, listener);
    },
    removeEventListener: (type: string, listener: (event: unknown) => void) => {
      docListeners.delete(type);
      void listener;
    },
  };
  const win = {
    addEventListener: (type: string, listener: (event: unknown) => void) => {
      winListeners.set(type, listener);
    },
    removeEventListener: (type: string, listener: (event: unknown) => void) => {
      winListeners.delete(type);
      void listener;
    },
  };
  return { doc, win, docListeners, winListeners };
}

test("QR hace tick inmediato al volver visible", async () => {
  const { doc, win, docListeners } = fakeTargets();
  let calls = 0;
  const fetchImpl = (async () => {
    calls += 1;
    return new Response(JSON.stringify({ data: stateWithStatus("pending_payment") }), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  }) as typeof fetch;
  const stop = startQrOrderWatcher({
    token: "tok",
    initialOrderStatus: "pending_payment",
    fetchImpl,
    onOrderStatus: () => {},
    onPaid: () => {},
    doc,
    win,
    schedule: () => 1,
    cancel: () => {},
  });
  await new Promise((resolveTick) => setImmediate(resolveTick));
  assert.equal(calls, 1, "tick inicial");
  doc.visibilityState = "visible";
  docListeners.get("visibilitychange")?.({});
  await new Promise((resolveTick) => setImmediate(resolveTick));
  assert.equal(calls, 2, "tick inmediato al volver visible");
  stop();
});

test("QR redirige a /pedido/[token] una sola vez al confirmarse pago", async () => {
  const { doc, win, winListeners } = fakeTargets();
  let calls = 0;
  let paid = 0;
  const statuses: string[] = [];
  const fetchImpl = (async () => {
    calls += 1;
    return new Response(JSON.stringify({ data: stateWithStatus("paid") }), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  }) as typeof fetch;
  const stop = startQrOrderWatcher({
    token: "tok-qr",
    initialOrderStatus: "pending_payment",
    fetchImpl,
    onOrderStatus: (status) => statuses.push(status),
    onPaid: () => {
      paid += 1;
    },
    doc,
    win,
    schedule: () => 1,
    cancel: () => {},
  });
  await new Promise((resolveTick) => setImmediate(resolveTick));
  winListeners.get("pageshow")?.({ persisted: true });
  await new Promise((resolveTick) => setImmediate(resolveTick));
  assert.equal(paid, 1, "redirige exactamente una vez");
  assert.deepEqual(statuses, ["paid"]);
  assert.equal(calls, 1, "el poll se detiene tras confirmar");
  stop();
});

test("QR no redirige si pedido sigue pendiente o expiró", async () => {
  for (const status of ["pending_payment", "expired", "cancelled"]) {
    const { doc, win } = fakeTargets();
    let paid = 0;
    const fetchImpl = (async () =>
      new Response(JSON.stringify({ data: stateWithStatus(status) }), {
        status: 200,
        headers: { "content-type": "application/json" },
      })) as typeof fetch;
    const stop = startQrOrderWatcher({
      token: "tok",
      initialOrderStatus: "pending_payment",
      fetchImpl,
      onOrderStatus: () => {},
      onPaid: () => {
        paid += 1;
      },
      doc,
      win,
      schedule: () => 1,
      cancel: () => {},
    });
    await new Promise((resolveTick) => setImmediate(resolveTick));
    assert.equal(paid, 0, status);
    stop();
  }
});

test("QrPaymentView usa poller con intervalo 5000", () => {
  assert.equal(ORDER_POLL_INTERVAL_MS, 5000);
  const view = read("src/features/checkout/components/qr-payment-view.tsx");
  const watcher = read("src/features/checkout/lib/qr-order-watcher.ts");
  assert.match(view, /startQrOrderWatcher/);
  assert.match(view, /router\.replace\(`\/pedido\/\$\{token\}`\)/);
  assert.match(watcher, /startOrderStatusPoll/);
  assert.match(watcher, /intervalMs:\s*ORDER_POLL_INTERVAL_MS/);
});

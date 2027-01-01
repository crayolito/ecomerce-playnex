/**
 * S9/S10 — UI de pago Binance SAPI: formato/copia exactos, poll cada 10 s con
 * visibilitychange/pageshow, descarte de respuestas viejas, redirección única
 * al pagarse, botón Verificar (manual:true), render de QR/monto/código/contador
 * y verificación estática de que el cliente no importa credenciales SAPI.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import {
  binanceCopyValues,
  copyTextToClipboard,
  formatBinanceAmount,
} from "../../src/features/checkout/lib/binance-payment-format.ts";
import {
  BINANCE_SYNC_POLL_INTERVAL_MS,
  postBinanceSync,
  startBinancePaymentPoll,
  type BinanceSyncOutcome,
  type BinanceSyncState,
} from "../../src/features/checkout/lib/binance-payment-poll.ts";
import type { PaymentStatus } from "../../src/features/checkout/lib/contract.ts";
import { INTERNAL_ERROR, RATE_LIMITED } from "../../src/lib/errors/codes.ts";
import {
  loadComponent,
  React,
  renderToHtml,
} from "../home-editable/render-helper.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const read = (relativePath: string) =>
  readFileSync(join(root, relativePath), "utf8");

function syncState(
  orderStatus: string,
  result: BinanceSyncState["binanceSync"]["result"] = "synced",
  paymentStatus: PaymentStatus = "pending",
): BinanceSyncState {
  return {
    order: {
      publicCode: "PNX-BIN",
      status: orderStatus,
      currency: "USD",
      total: "10.00",
      displayTotal: "10.00",
      displayCurrency: "USD",
      expiresAt: "2026-12-22T20:15:00.000Z",
      updatedAt: "2026-12-22T20:00:00.000Z",
    },
    payment: {
      paymentId: "pay-1",
      methodCode: "binance_pay",
      status: paymentStatus,
      currency: "USD",
      amountExpected: "10.00371",
      displayAmountExpected: "10.00371",
      displayCurrency: "USD",
      amountBob: "69.60",
      expiresAt: "2026-12-22T20:15:00.000Z",
      displayPayload: null,
      checkoutUrl: null,
      fixedQr: {
        version: 1,
        publicId: "payments/qr",
        format: "png",
        sha256: "abc",
        src: "https://res.cloudinary.com/demo/image/upload/payments/qr.png",
      },
      noteCode: "PX7K2",
    },
    items: [],
    binanceSync: { result, manual: false },
  };
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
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

const flush = () => new Promise((resolveTick) => setImmediate(resolveTick));

test("S9: formato/copia — monto con 5 decimales exactos y código solo de 5 caracteres", () => {
  assert.equal(formatBinanceAmount("10.00371"), "10.00371");
  assert.equal(formatBinanceAmount("10.0008"), "10.00080");
  assert.equal(formatBinanceAmount("12.50"), "12.50000");
  assert.equal(formatBinanceAmount("10"), "10.00000");
  assert.equal(formatBinanceAmount(" 10.00371 "), "10.00371");
  assert.equal(formatBinanceAmount("10.123456"), "10.123456");
  assert.equal(formatBinanceAmount("no-decimal"), "no-decimal");

  const values = binanceCopyValues({
    amountExpected: "10.00371",
    noteCode: "PX7K2",
  });
  assert.deepEqual(values, { amount: "10.00371", noteCode: "PX7K2" });
  assert.equal(
    formatBinanceAmount("10.0008").includes("USD"),
    false,
    "lo copiado no lleva símbolo ni moneda",
  );
  assert.equal(values.amount.includes(","), false, "sin separador de miles");
});

test("S9: copiar escribe exactamente el valor en el port clipboard (sin lanzar)", async () => {
  const written: string[] = [];
  const clipboard = {
    async writeText(text: string) {
      written.push(text);
    },
  };
  const values = binanceCopyValues({
    amountExpected: "10.00371",
    noteCode: "PX7K2",
  });
  assert.equal(await copyTextToClipboard(clipboard, values.amount), true);
  assert.equal(await copyTextToClipboard(clipboard, values.noteCode), true);
  assert.deepEqual(written, ["10.00371", "PX7K2"]);

  const failing = {
    async writeText() {
      throw new Error("denied");
    },
  };
  assert.equal(await copyTextToClipboard(failing, "10.00371"), false);
  assert.equal(await copyTextToClipboard(null, "10.00371"), false);
  assert.equal(await copyTextToClipboard(undefined, "PX7K2"), false);
});

test("S8/S9: postBinanceSync llama al endpoint con manual y token codificado", async () => {
  const calls: { url: string; init: RequestInit | undefined }[] = [];
  const state = syncState("pending_payment");
  const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
    calls.push({ url: String(input), init });
    return jsonResponse({ data: state });
  }) as typeof fetch;

  const pollResult = await postBinanceSync(fetchImpl, "tok/en", false);
  assert.deepEqual(pollResult, {
    data: state,
    errorCode: null,
    correlationId: null,
  });
  assert.equal(calls[0]!.url, "/api/orders/tok%2Fen/binance/sync");
  assert.equal(calls[0]!.init?.method, "POST");
  assert.equal(calls[0]!.init?.cache, "no-store");
  assert.equal(
    new Headers(calls[0]!.init?.headers).get("content-type"),
    "application/json",
  );
  assert.equal(calls[0]!.init?.body, JSON.stringify({ manual: false }));

  await postBinanceSync(fetchImpl, "tok", true);
  assert.equal(calls[1]!.url, "/api/orders/tok/binance/sync");
  assert.equal(calls[1]!.init?.body, JSON.stringify({ manual: true }));

  const rateLimited = (async () =>
    jsonResponse(
      { code: RATE_LIMITED, correlationId: "corr-429" },
      429,
    )) as typeof fetch;
  assert.deepEqual(await postBinanceSync(rateLimited, "tok", true), {
    data: null,
    errorCode: RATE_LIMITED,
    correlationId: "corr-429",
  });

  const brokenCode = (async () =>
    jsonResponse({ code: 42 }, 500)) as typeof fetch;
  assert.deepEqual(await postBinanceSync(brokenCode, "tok", false), {
    data: null,
    errorCode: "UNKNOWN_ERROR",
    correlationId: null,
  });

  const offline = (async () => {
    throw new Error("offline");
  }) as typeof fetch;
  assert.deepEqual(await postBinanceSync(offline, "tok", false), {
    data: null,
    errorCode: "NETWORK_ERROR",
    correlationId: null,
  });

  const invalidJson = (async () =>
    new Response("boom", { status: 502 })) as typeof fetch;
  assert.deepEqual(await postBinanceSync(invalidJson, "tok", false), {
    data: null,
    errorCode: "UNKNOWN_ERROR",
    correlationId: null,
  });

  const notJson200 = (async () =>
    new Response("boom", { status: 200 })) as typeof fetch;
  assert.deepEqual(await postBinanceSync(notJson200, "tok", false), {
    data: null,
    errorCode: "NETWORK_ERROR",
    correlationId: null,
  });
});

test("S9: poll inmediato al montar y cada 10 s; stop cancela y desuscribe", async () => {
  assert.equal(BINANCE_SYNC_POLL_INTERVAL_MS, 10_000);
  const { doc, win, docListeners, winListeners } = fakeTargets();
  let calls = 0;
  const scheduled: { fn: () => void; ms: number }[] = [];
  const cancelled: unknown[] = [];
  const fetchImpl = (async () => {
    calls += 1;
    return jsonResponse({ data: syncState("pending_payment") });
  }) as typeof fetch;

  const controller = startBinancePaymentPoll({
    token: "tok",
    fetchImpl,
    onResult: () => {},
    onPaid: () => {},
    doc,
    win,
    schedule: (fn, ms) => {
      scheduled.push({ fn, ms });
      return 77;
    },
    cancel: (handle) => cancelled.push(handle),
  });
  await flush();
  assert.equal(calls, 1, "tick inmediato");
  assert.equal(scheduled.length, 1);
  assert.equal(scheduled[0]!.ms, 10_000);

  scheduled[0]!.fn();
  await flush();
  assert.equal(calls, 2, "tick programado");

  controller.stop();
  assert.deepEqual(cancelled, [77]);
  assert.equal(docListeners.size, 0);
  assert.equal(winListeners.size, 0);
  scheduled[0]!.fn();
  await flush();
  assert.equal(calls, 2, "tras stop no vuelve a consultar");
});

test("S9: visibilitychange visible y pageshow disparan tick inmediato", async () => {
  const { doc, win, docListeners, winListeners } = fakeTargets();
  let calls = 0;
  const fetchImpl = (async () => {
    calls += 1;
    return jsonResponse({ data: syncState("pending_payment") });
  }) as typeof fetch;
  const controller = startBinancePaymentPoll({
    token: "tok",
    fetchImpl,
    onResult: () => {},
    onPaid: () => {},
    doc,
    win,
    schedule: () => 1,
    cancel: () => {},
  });
  await flush();
  assert.equal(calls, 1);

  doc.visibilityState = "hidden";
  docListeners.get("visibilitychange")?.({});
  await flush();
  assert.equal(calls, 1, "oculta no consulta");

  doc.visibilityState = "visible";
  docListeners.get("visibilitychange")?.({});
  await flush();
  assert.equal(calls, 2, "al volver visible consulta");

  winListeners.get("pageshow")?.({ persisted: true });
  await flush();
  assert.equal(calls, 3, "pageshow consulta");
  controller.stop();
});

test("S9: redirige una sola vez al pagarse (paid/fulfilling/completed) y deja de consultar", async () => {
  for (const status of ["paid", "fulfilling", "completed"]) {
    let fetchCalls = 0;
    let paidCalls = 0;
    const results: BinanceSyncOutcome[] = [];
    const fetchImpl = (async () => {
      fetchCalls += 1;
      return jsonResponse({ data: syncState(status) });
    }) as typeof fetch;
    const controller = startBinancePaymentPoll({
      token: "tok",
      fetchImpl,
      onResult: (outcome) => results.push(outcome),
      onPaid: () => {
        paidCalls += 1;
      },
      doc: null,
      win: null,
      schedule: () => 1,
      cancel: () => {},
    });
    await flush();
    assert.equal(paidCalls, 1, status);
    assert.equal(results.length, 1, status);
    assert.equal(results[0]!.data?.order.status, status);
    assert.equal(fetchCalls, 1);
    // Ya detenido: un Verificar posterior no consulta.
    const manual = await controller.verifyManual();
    assert.equal(manual, null);
    assert.equal(fetchCalls, 1);
  }
});

test("S9: si sigue pendiente no redirige; un error de red tampoco redirige", async () => {
  const results: BinanceSyncOutcome[] = [];
  let paidCalls = 0;
  let call = 0;
  const fetchImpl = (async () => {
    call += 1;
    if (call === 1) return jsonResponse({ data: syncState("pending_payment") });
    return new Response(JSON.stringify({ code: INTERNAL_ERROR }), { status: 500 });
  }) as typeof fetch;
  const controller = startBinancePaymentPoll({
    token: "tok",
    fetchImpl,
    onResult: (outcome) => results.push(outcome),
    onPaid: () => {
      paidCalls += 1;
    },
    doc: null,
    win: null,
    schedule: () => 1,
    cancel: () => {},
  });
  await flush();
  assert.equal(results.length, 1);
  assert.equal(results[0]!.manual, false);
  assert.equal(results[0]!.errorCode, null);
  assert.equal(paidCalls, 0);

  const manual = await controller.verifyManual();
  assert.equal(manual?.manual, true);
  assert.equal(manual?.data, null);
  assert.equal(manual?.errorCode, INTERNAL_ERROR);
  assert.equal(paidCalls, 0);
  assert.equal(results.length, 2);
  controller.stop();
});

test("S9: botón Verificar llama con manual:true y una respuesta vieja se descarta", async () => {
  const pending: ((response: Response) => void)[] = [];
  const bodies: string[] = [];
  const fetchImpl = ((_input: RequestInfo | URL, init?: RequestInit) => {
    bodies.push(String(init?.body));
    return new Promise<Response>((resolveResponse) => {
      pending.push(resolveResponse);
    });
  }) as typeof fetch;
  const results: BinanceSyncOutcome[] = [];
  const scheduled: (() => void)[] = [];
  const controller = startBinancePaymentPoll({
    token: "tok",
    fetchImpl,
    onResult: (outcome) => results.push(outcome),
    onPaid: () => {},
    doc: null,
    win: null,
    schedule: (fn) => {
      scheduled.push(fn);
      return 1;
    },
    cancel: () => {},
  });

  // Tick inicial (poll) queda en vuelo.
  assert.equal(pending.length, 1);
  assert.equal(bodies[0], JSON.stringify({ manual: false }));

  // El usuario pulsa Verificar antes de que responda el poll.
  const manualPromise = controller.verifyManual();
  assert.equal(pending.length, 2);
  assert.equal(bodies[1], JSON.stringify({ manual: true }));

  // Responde primero el manual; el poll viejo llega después y se descarta.
  pending[1]!(jsonResponse({ data: syncState("pending_payment") }));
  const manualOutcome = await manualPromise;
  assert.equal(manualOutcome?.manual, true);
  assert.equal(results.length, 1);
  assert.equal(results[0]!.manual, true);

  pending[0]!(jsonResponse({ data: syncState("expired", "error", "expired") }));
  await flush();
  assert.equal(results.length, 1, "respuesta vieja descartada");

  // Otro tick programado y respuesta vieja del manual anterior.
  scheduled[0]!();
  assert.equal(pending.length, 3);
  pending[2]!(jsonResponse({ data: syncState("pending_payment") }));
  await flush();
  assert.equal(results.length, 2);
  assert.equal(results[1]!.manual, false);
  controller.stop();
});

test("S9: componente muestra QR, monto/código con copiar, contador, Verificar y poll; sin HTML crudo", () => {
  const source = read(
    "src/features/checkout/components/binance-payment-view.tsx",
  );
  assert.match(source, /QrCodeDisplay/);
  assert.match(source, /fixedQr=\{fixedQr\}/);
  assert.match(source, /remainingSeconds=\{remainingSeconds\}/);
  assert.match(source, /expired=\{expired\}/);
  assert.match(source, /Pon este código en la nota/);
  assert.match(source, /Copiar monto/);
  assert.match(source, /Copiar código/);
  assert.match(source, /binanceCopyValues\(\{ amountExpected: amount, noteCode \}\)/);
  assert.match(source, /copyTextToClipboard\(navigator\.clipboard, value\)/);
  assert.match(source, /role="status"/);
  assert.match(source, /aria-live="polite"/);
  assert.match(source, /"Copiado"/);
  assert.match(source, /text-h1/);
  assert.match(source, /tabular-nums/);
  assert.match(source, /Verificar/);
  assert.match(source, /Verificando…/);
  assert.match(source, /startBinancePaymentPoll/);
  assert.match(source, /fetchImpl: fetch/);
  assert.match(source, /router\.replace\(`\/pedido\/\$\{token\}`\)/);
  assert.match(source, /clearPendingOrderIfToken\(token\)/);
  assert.match(source, /BINANCE_SYNC_POLL_INTERVAL_MS/);
  assert.match(source, /Comprobando tu pago automáticamente cada/);
  assert.match(source, /RepurchaseButton/);
  assert.equal(source.includes("dangerouslySetInnerHTML"), false);
  assert.equal(source.includes("innerHTML"), false);
  assert.equal(source.includes("BINANCE_SAPI"), false);
  assert.equal(source.includes("binance-sapi"), false);
  // Feedback de error por catálogo del contrato de errores y espera por throttling.
  assert.match(source, /checkoutErrorCopy\(outcome\.errorCode\)/);
  assert.match(source, /INTERNAL_ERROR/);
  assert.match(source, /Código de referencia/);
  assert.match(source, /No pudimos verificar el pago/);
  assert.match(source, /Espera unos segundos antes de verificar/);
});

test("S9: la página QR usa BinancePaymentView solo con fixedQr + noteCode; legacy conserva QrPaymentView", () => {
  const source = read("src/app/(shop)/checkout/pago/[token]/qr/page.tsx");
  assert.match(source, /import \{ BinancePaymentView \}/);
  assert.match(
    source,
    /payment\.methodCode === "binance_pay" &&\s+payment\.fixedQr !== null &&\s+payment\.noteCode !== null/,
  );
  assert.match(source, /<BinancePaymentView/);
  assert.match(source, /noteCode=\{payment\.noteCode\}/);
  assert.match(source, /fixedQr=\{payment\.fixedQr\}/);
  assert.match(source, /<QrPaymentView/);
  assert.match(source, /methodCode=\{payment\.methodCode\}/);
  assert.equal(source.includes("dangerouslySetInnerHTML"), false);
});

test("S2: BinancePaymentView renderiza QR, monto exacto, timer, código y Verificar", () => {
  const { BinancePaymentView } = loadComponent(
    "src/features/checkout/components/binance-payment-view.tsx",
  );
  const html = renderToHtml(
    React.createElement(BinancePaymentView, {
      token: "tok",
      amount: "10.00371",
      currency: "USD",
      displayAmount: "69.60",
      displayCurrency: "BOB",
      publicCode: "PNX-BIN",
      paymentId: "pay-1",
      fixedQr: {
        version: 1,
        publicId: "payments/qr",
        format: "png",
        sha256: "a".repeat(64),
        src: "https://res.cloudinary.com/demo/image/upload/v1/payments/qr.png",
      },
      noteCode: "PX7K2",
      expiresAt: new Date(Date.now() + 15 * 60_000).toISOString(),
      paymentStatus: "pending",
      orderStatus: "pending_payment",
    }),
  );
  assert.match(html, /data-testid="qr-fixed-image"/);
  assert.match(
    html,
    /src="https:\/\/res\.cloudinary\.com\/demo\/image\/upload\/v1\/payments\/qr\.png"/,
  );
  assert.match(html, /data-testid="binance-amount"[^>]*>10\.00371 USD</);
  assert.match(html, /data-testid="binance-note-code"[^>]*>PX7K2</);
  assert.match(html, /data-testid="binance-copy-amount"/);
  assert.match(html, /data-testid="binance-copy-code"/);
  assert.match(html, /data-testid="binance-verify-button"/);
  assert.match(html, /data-testid="qr-countdown"/);
});

test("S9: módulos cliente nuevos no importan credenciales SAPI ni server-only", () => {
  const files = [
    "src/features/checkout/components/binance-payment-view.tsx",
    "src/features/checkout/lib/binance-payment-poll.ts",
    "src/features/checkout/lib/binance-payment-format.ts",
  ];
  for (const file of files) {
    const source = read(file);
    for (const forbidden of [
      "BINANCE_SAPI",
      "binance-sapi-config",
      "binance-sapi-client",
      "server-only",
      "process.env",
    ]) {
      assert.equal(source.includes(forbidden), false, `${file} contiene ${forbidden}`);
    }
  }
});

/**
 * T5 — UI/presentación/poll de recarga de billetera (S3/S4/S10): montos
 * rápidos, copy de errores en español sin códigos crudos, etiqueta «Recarga»,
 * poll cada 10 s con visibilitychange/pageshow, Verificar manual, descarte de
 * respuestas viejas, estados finales y verificación estática de seguridad.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import {
  INTERNAL_ERROR,
  RATE_LIMITED,
  WALLET_TOPUP_DAILY_LIMIT,
  WALLET_TOPUP_INVALID_AMOUNT,
  WALLET_TOPUP_NOT_FOUND,
  WALLET_TOPUP_REVIEW_PENDING,
} from "../../src/lib/errors/codes.ts";
import {
  INITIAL_WALLET_TOPUP_STATE,
  TOPUP_QUICK_AMOUNTS,
  walletEntryTypeLabel,
  walletTopupActionErrorMessage,
  walletTopupErrorCopy,
  walletTopupStateKind,
  walletTopupSyncFeedback,
} from "../../src/features/cuenta/lib/wallet-topup-presentation.ts";
import {
  WALLET_TOPUP_POLL_INTERVAL_MS,
  postWalletTopupSync,
  startWalletTopupPoll,
  type WalletTopupSyncData,
  type WalletTopupSyncOutcome,
} from "../../src/features/cuenta/lib/wallet-topup-poll.ts";
import type {
  WalletTopupClientView,
  WalletTopupStatus,
} from "../../src/features/cuenta/lib/wallet-topup-types.ts";
import { validateTopupAmountBob } from "../../src/features/payments/domain/wallet-topup.ts";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const read = (relativePath: string) => readFileSync(join(root, relativePath), "utf8");

const baseTopup: WalletTopupClientView = {
  status: "pending",
  amountBob: "100.00",
  baseUsdt: "14.37",
  amountUsdtExpected: "14.37000",
  fxRateToBob: "6.960000",
  noteCode: "AAAAA",
  expiresAt: "2026-12-23T20:15:00.000Z",
  createdAt: "2026-12-23T20:00:00.000Z",
  confirmedAt: null,
  fixedQr: {
    version: 1,
    publicId: "payments/qr",
    format: "png",
    sha256: "abc",
    src: "https://res.cloudinary.com/demo/image/upload/payments/qr.png",
  },
  failureReason: null,
  reviewReason: null,
};

function syncData(
  status: WalletTopupStatus,
  result: WalletTopupSyncData["binanceSync"]["result"] = "synced",
): WalletTopupSyncData {
  return {
    topup: { ...baseTopup, status },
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

test("T5: montos rápidos 20/50/100/200/500 y validación Bs 20–500 con 2 decimales", () => {
  assert.deepEqual([...TOPUP_QUICK_AMOUNTS], ["20.00", "50.00", "100.00", "200.00", "500.00"]);
  assert.deepEqual(validateTopupAmountBob("20"), { ok: true, amountBob: "20.00" });
  assert.deepEqual(validateTopupAmountBob("500.00"), { ok: true, amountBob: "500.00" });
  assert.deepEqual(validateTopupAmountBob("123.45"), { ok: true, amountBob: "123.45" });
  for (const invalid of ["19.99", "500.01", "10.123", "-20", "abc", "", null]) {
    assert.equal(validateTopupAmountBob(invalid).ok, false, String(invalid));
  }
});

test("T5: copy de errores en español sin códigos crudos y feedback de sync", () => {
  assert.deepEqual(INITIAL_WALLET_TOPUP_STATE, { status: "idle" });

  const invalid = walletTopupErrorCopy(WALLET_TOPUP_INVALID_AMOUNT);
  assert.match(invalid, /Bs 20/);
  assert.match(invalid, /Bs 500/);
  assert.equal(invalid.includes(WALLET_TOPUP_INVALID_AMOUNT), false);
  assert.equal(
    walletTopupErrorCopy(WALLET_TOPUP_DAILY_LIMIT).includes(WALLET_TOPUP_DAILY_LIMIT),
    false,
  );
  assert.match(walletTopupErrorCopy(WALLET_TOPUP_DAILY_LIMIT), /límite diario/);
  assert.equal(
    walletTopupErrorCopy(WALLET_TOPUP_REVIEW_PENDING).includes(WALLET_TOPUP_REVIEW_PENDING),
    false,
  );
  assert.match(walletTopupErrorCopy(WALLET_TOPUP_REVIEW_PENDING), /revisión/);
  assert.equal(walletTopupErrorCopy(null), walletTopupErrorCopy("CODIGO_RARO"));
  assert.equal(walletTopupErrorCopy("CODIGO_RARO").includes("CODIGO_RARO"), false);

  const internal = walletTopupActionErrorMessage(INTERNAL_ERROR, "corr-123");
  assert.match(internal, /Código de referencia: corr-123/);
  assert.equal(
    walletTopupActionErrorMessage(WALLET_TOPUP_INVALID_AMOUNT, "corr-123").includes("corr-123"),
    false,
  );

  assert.equal(walletEntryTypeLabel("topup_credit"), "Recarga");
  assert.equal(walletEntryTypeLabel("refund_credit"), "Reembolso");
  assert.equal(walletEntryTypeLabel("purchase_debit"), "Compra");
  assert.equal(walletEntryTypeLabel("purchase_reversal"), "Reversión");
  assert.equal(walletEntryTypeLabel("admin_adjustment"), "Ajuste");
  assert.equal(walletEntryTypeLabel("otro"), "otro");

  assert.equal(walletTopupSyncFeedback({ result: "error" }), "No pudimos verificar el pago. Reintentá en unos segundos.");
  assert.equal(walletTopupSyncFeedback({ result: "throttled" }), "Esperá unos segundos antes de verificar de nuevo.");
  assert.match(walletTopupSyncFeedback({ result: "unconfigured" }) ?? "", /no está disponible/);
  assert.match(walletTopupSyncFeedback({ result: "synced" }) ?? "", /Todavía no registramos tu pago/);
  assert.equal(walletTopupSyncFeedback({ errorCode: RATE_LIMITED }), "Esperá unos segundos antes de verificar de nuevo.");
  assert.equal(walletTopupSyncFeedback({ errorCode: WALLET_TOPUP_NOT_FOUND }), "No encontramos esta recarga.");
  assert.match(
    walletTopupSyncFeedback({ errorCode: INTERNAL_ERROR, correlationId: "corr-9" }) ?? "",
    /Código de referencia: corr-9/,
  );
  assert.equal(walletTopupSyncFeedback({}), null);
});

test("T5: estados de recarga — éxito (confirmado/tardío), revisión, mismatch, vencida y rechazada", () => {
  assert.equal(walletTopupStateKind("created"), "pending");
  assert.equal(walletTopupStateKind("pending"), "pending");
  assert.equal(walletTopupStateKind("confirmed"), "success");
  assert.equal(walletTopupStateKind("late_confirmed"), "success");
  assert.equal(walletTopupStateKind("review"), "review");
  assert.equal(walletTopupStateKind("mismatch"), "mismatch");
  assert.equal(walletTopupStateKind("expired"), "expired");
  assert.equal(walletTopupStateKind("rejected"), "rejected");
});

test("T5: postWalletTopupSync llama al endpoint con manual y token codificado; errores no lanzan", async () => {
  const calls: { url: string; init: RequestInit | undefined }[] = [];
  const data = syncData("pending");
  const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
    calls.push({ url: String(input), init });
    return jsonResponse({ data });
  }) as typeof fetch;

  const result = await postWalletTopupSync(fetchImpl, "tok/en", false);
  assert.deepEqual(result, { data, errorCode: null, correlationId: null });
  assert.equal(calls[0]!.url, "/api/wallet/topups/tok%2Fen/binance/sync");
  assert.equal(calls[0]!.init?.method, "POST");
  assert.equal(calls[0]!.init?.cache, "no-store");
  assert.equal(new Headers(calls[0]!.init?.headers).get("content-type"), "application/json");
  assert.equal(calls[0]!.init?.body, JSON.stringify({ manual: false }));

  await postWalletTopupSync(fetchImpl, "tok", true);
  assert.equal(calls[1]!.url, "/api/wallet/topups/tok/binance/sync");
  assert.equal(calls[1]!.init?.body, JSON.stringify({ manual: true }));

  const rateLimited = (async () =>
    jsonResponse({ code: RATE_LIMITED, correlationId: "corr-429" }, 429)) as typeof fetch;
  assert.deepEqual(await postWalletTopupSync(rateLimited, "tok", true), {
    data: null,
    errorCode: RATE_LIMITED,
    correlationId: "corr-429",
  });

  const brokenCode = (async () => jsonResponse({ code: 42 }, 500)) as typeof fetch;
  assert.deepEqual(await postWalletTopupSync(brokenCode, "tok", false), {
    data: null,
    errorCode: "UNKNOWN_ERROR",
    correlationId: null,
  });

  const offline = (async () => {
    throw new Error("offline");
  }) as typeof fetch;
  assert.deepEqual(await postWalletTopupSync(offline, "tok", false), {
    data: null,
    errorCode: "NETWORK_ERROR",
    correlationId: null,
  });

  const invalidJson = (async () => new Response("boom", { status: 502 })) as typeof fetch;
  assert.deepEqual(await postWalletTopupSync(invalidJson, "tok", false), {
    data: null,
    errorCode: "UNKNOWN_ERROR",
    correlationId: null,
  });

  const notJson200 = (async () => new Response("boom", { status: 200 })) as typeof fetch;
  assert.deepEqual(await postWalletTopupSync(notJson200, "tok", false), {
    data: null,
    errorCode: "NETWORK_ERROR",
    correlationId: null,
  });
});

test("T5: poll inmediato al montar y cada 10 s; stop cancela y desuscribe", async () => {
  assert.equal(WALLET_TOPUP_POLL_INTERVAL_MS, 10_000);
  const { doc, win, docListeners, winListeners } = fakeTargets();
  let calls = 0;
  const scheduled: { fn: () => void; ms: number }[] = [];
  const cancelled: unknown[] = [];
  const fetchImpl = (async () => {
    calls += 1;
    return jsonResponse({ data: syncData("pending") });
  }) as typeof fetch;

  const controller = startWalletTopupPoll({
    token: "tok",
    fetchImpl,
    onResult: () => {},
    onConfirmed: () => {},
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

test("T5: visibilitychange visible y pageshow disparan tick inmediato", async () => {
  const { doc, win, docListeners, winListeners } = fakeTargets();
  let calls = 0;
  const fetchImpl = (async () => {
    calls += 1;
    return jsonResponse({ data: syncData("pending") });
  }) as typeof fetch;
  const controller = startWalletTopupPoll({
    token: "tok",
    fetchImpl,
    onResult: () => {},
    onConfirmed: () => {},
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

test("T5: confirmado/tardío llama onConfirmed una vez y detiene el poll", async () => {
  for (const status of ["confirmed", "late_confirmed"] as const) {
    let fetchCalls = 0;
    let confirmedCalls = 0;
    const results: WalletTopupSyncOutcome[] = [];
    const fetchImpl = (async () => {
      fetchCalls += 1;
      return jsonResponse({ data: syncData(status) });
    }) as typeof fetch;
    const controller = startWalletTopupPoll({
      token: "tok",
      fetchImpl,
      onResult: (outcome) => results.push(outcome),
      onConfirmed: () => {
        confirmedCalls += 1;
      },
      doc: null,
      win: null,
      schedule: () => 1,
      cancel: () => {},
    });
    await flush();
    assert.equal(confirmedCalls, 1, status);
    assert.equal(results.length, 1, status);
    assert.equal(results[0]!.data?.topup.status, status);
    assert.equal(fetchCalls, 1);
    const manual = await controller.verifyManual();
    assert.equal(manual, null, status);
    assert.equal(fetchCalls, 1, status);
  }
});

test("T5: estados finales (expired/review/mismatch/rejected) detienen el poll sin onConfirmed", async () => {
  for (const status of ["expired", "review", "mismatch", "rejected"] as const) {
    let fetchCalls = 0;
    let confirmedCalls = 0;
    let cancelled = 0;
    const fetchImpl = (async () => {
      fetchCalls += 1;
      return jsonResponse({ data: syncData(status) });
    }) as typeof fetch;
    const controller = startWalletTopupPoll({
      token: "tok",
      fetchImpl,
      onResult: () => {},
      onConfirmed: () => {
        confirmedCalls += 1;
      },
      doc: null,
      win: null,
      schedule: () => 55,
      cancel: () => {
        cancelled += 1;
      },
    });
    await flush();
    assert.equal(fetchCalls, 1, status);
    assert.equal(confirmedCalls, 0, status);
    assert.equal(cancelled, 1, status);
    const manual = await controller.verifyManual();
    assert.equal(manual, null, status);
    assert.equal(fetchCalls, 1, status);
  }
});

test("T5: un error de red no detiene el poll ni confirma", async () => {
  const results: WalletTopupSyncOutcome[] = [];
  let confirmedCalls = 0;
  let call = 0;
  const fetchImpl = (async () => {
    call += 1;
    if (call === 1) return jsonResponse({ data: syncData("pending") });
    return jsonResponse({ code: INTERNAL_ERROR }, 500);
  }) as typeof fetch;
  const controller = startWalletTopupPoll({
    token: "tok",
    fetchImpl,
    onResult: (outcome) => results.push(outcome),
    onConfirmed: () => {
      confirmedCalls += 1;
    },
    doc: null,
    win: null,
    schedule: () => 1,
    cancel: () => {},
  });
  await flush();
  assert.equal(results.length, 1);
  assert.equal(results[0]!.manual, false);
  assert.equal(confirmedCalls, 0);

  const manual = await controller.verifyManual();
  assert.equal(manual?.manual, true);
  assert.equal(manual?.data, null);
  assert.equal(manual?.errorCode, INTERNAL_ERROR);
  assert.equal(confirmedCalls, 0);
  assert.equal(results.length, 2);
  controller.stop();
});

test("T5: Verificar llama con manual:true y una respuesta vieja se descarta", async () => {
  const pending: ((response: Response) => void)[] = [];
  const bodies: string[] = [];
  const fetchImpl = ((_input: RequestInfo | URL, init?: RequestInit) => {
    bodies.push(String(init?.body));
    return new Promise<Response>((resolveResponse) => {
      pending.push(resolveResponse);
    });
  }) as typeof fetch;
  const results: WalletTopupSyncOutcome[] = [];
  const scheduled: (() => void)[] = [];
  const controller = startWalletTopupPoll({
    token: "tok",
    fetchImpl,
    onResult: (outcome) => results.push(outcome),
    onConfirmed: () => {},
    doc: null,
    win: null,
    schedule: (fn) => {
      scheduled.push(fn);
      return 1;
    },
    cancel: () => {},
  });

  assert.equal(pending.length, 1);
  assert.equal(bodies[0], JSON.stringify({ manual: false }));

  const manualPromise = controller.verifyManual();
  assert.equal(pending.length, 2);
  assert.equal(bodies[1], JSON.stringify({ manual: true }));

  pending[1]!(jsonResponse({ data: syncData("pending") }));
  const manualOutcome = await manualPromise;
  assert.equal(manualOutcome?.manual, true);
  assert.equal(results.length, 1);
  assert.equal(results[0]!.manual, true);

  pending[0]!(jsonResponse({ data: syncData("expired") }));
  await flush();
  assert.equal(results.length, 1, "respuesta vieja descartada");

  scheduled[0]!();
  assert.equal(pending.length, 3);
  pending[2]!(jsonResponse({ data: syncData("pending") }));
  await flush();
  assert.equal(results.length, 2);
  assert.equal(results[1]!.manual, false);
  controller.stop();
});

test("T5: billetera muestra Recargar saldo/pendiente y mapea topup_credit → Recarga", () => {
  const page = read("src/app/(cuenta)/cuenta/billetera/page.tsx");
  assert.match(page, /getCuentaSession/);
  assert.match(page, /redirect\("\/login\?next=\/cuenta\/billetera"\)/);
  assert.match(page, /<WalletTopupPanel/);
  assert.match(page, /getOpenWalletTopupForUser\(pool, session\.userId\)/);
  assert.match(page, /openTopup=\{/);
  assert.match(page, /formatWalletAmount\(wallet\.balanceUsd, view\)/);
  assert.match(page, /walletEntryTypeLabel\(entry\.type\)/);
  assert.equal(page.includes("<input"), false);
  assert.equal(page.includes("denominationsCentavos"), false);

  const panel = read("src/app/(cuenta)/cuenta/billetera/wallet-topup-panel.tsx");
  assert.match(panel, /"use client"/);
  assert.match(panel, /Recargar saldo/);
  assert.match(panel, /topupFormCopy\(view\)/);
  assert.match(panel, /role="group"/);
  assert.match(panel, /aria-pressed/);
  assert.match(panel, /label=\{copy\.label\}/);
  assert.match(panel, /inputMode="decimal"/);
  assert.match(panel, /checkTopupInput\(amount, view\)/);
  assert.match(panel, /useActionState/);
  assert.match(panel, /startWalletTopupAction/);
  assert.match(panel, /resumeWalletTopupAction/);
  assert.match(panel, /Recarga pendiente de/);
  assert.match(panel, /Ver estado/);
  assert.match(panel, /Recarga en revisión/);
  assert.match(panel, /walletTopupActionErrorMessage/);
  assert.match(panel, /walletTopupErrorCopy\("WALLET_TOPUP_INVALID_AMOUNT", view\)/);
  for (const forbidden of ["BINANCE_SAPI", "binance-sapi", "server-only", "process.env"]) {
    assert.equal(panel.includes(forbidden), false, `panel contiene ${forbidden}`);
  }
});

test("T5: actions usan sesión/IP del servidor, monto crudo y redirect al token", () => {
  const actions = read("src/app/(cuenta)/cuenta/billetera/actions.ts");
  assert.match(actions, /"use server"/);
  assert.match(actions, /getSession\(\{ pool \}\)/);
  assert.match(actions, /resolveClientIp\(\{ headers: h \}\)/);
  assert.match(actions, /resolveRequestIdsFromHeaders/);
  assert.match(actions, /runStartWalletTopupAction/);
  assert.match(actions, /runResumeOpenWalletTopupAction/);
  assert.match(actions, /formData\.get\("amountBob"\)/);
  assert.match(actions, /redirect\(receiptUrl\(result\.token\)\)/);
  assert.match(actions, /\/cuenta\/billetera\/recarga\//);
  for (const forbidden of [
    'formData.get("userId")',
    'formData.get("amountUsdt")',
    'formData.get("fxRate")',
    'formData.get("status")',
    "BINANCE_SAPI",
    "binance-sapi",
  ]) {
    assert.equal(actions.includes(forbidden), false, `actions contiene ${forbidden}`);
  }

  const core = read("src/features/cuenta/lib/wallet-topup-actions-core.ts");
  assert.match(core, /import "server-only"/);
  assert.match(core, /resolveUserId/);
  assert.match(core, /createWalletTopup/);
  assert.match(core, /getOpenWalletTopupForUser/);
  assert.match(core, /amountBobRaw: open\.amountBob/);
});

test("T5: pantalla de recarga — QR fijo, monto/código con copiar, contador 15 min, poll 10 s y estados", () => {
  const page = read("src/app/(cuenta)/cuenta/billetera/recarga/[token]/page.tsx");
  assert.match(page, /export const dynamic = "force-dynamic"/);
  assert.match(page, /readWalletTopupByToken\(pool, token\)/);
  assert.match(page, /notFound\(\)/);
  assert.match(page, /WALLET_TOPUP_NOT_FOUND/);
  assert.match(page, /getCuentaSession/);
  assert.match(page, /redirect\("\/login\?next=\/cuenta\/billetera"\)/);
  assert.match(page, /loadAccountWallet\(pool, session\.userId\)/);
  assert.match(page, /<WalletTopupView/);
  assert.match(page, /robots: \{ index: false, follow: false \}/);
  for (const forbidden of ["dangerouslySetInnerHTML", "BINANCE_SAPI", "binance-sapi", "process.env"]) {
    assert.equal(page.includes(forbidden), false, `recarga page contiene ${forbidden}`);
  }

  const view = read("src/features/cuenta/components/wallet-topup-view.tsx");
  for (const expected of [
    "QrCodeDisplay",
    "fixedQr={topup.fixedQr}",
    "remainingSeconds={remainingSeconds}",
    "Pon este código en la nota",
    "Copiar monto",
    "Copiar código",
    "binanceCopyValues(",
    "copyTextToClipboard(navigator.clipboard, value)",
    "Recarga acreditada",
    "+{formatWalletAmount(topup.baseUsdt, view)}",
    "Saldo actual: {formatWalletAmount(balanceUsd, view)}",
    "Ver mi billetera",
    "Seguir comprando",
    '"/cuenta/billetera"',
    '"/catalogo"',
    "Recarga en revisión",
    "Recarga vencida",
    "Soporte lo revisará",
    "Verificar",
    "Verificando…",
    "startWalletTopupPoll",
    "fetchImpl: fetch",
    "router.refresh()",
    "WALLET_TOPUP_POLL_INTERVAL_MS",
    "Comprobando tu pago automáticamente cada",
    "Monto exacto a enviar",
    "Recargás ",
    "Tasa usada 1 USD =",
    'role="status"',
    'aria-live="polite"',
    '"Copiado"',
    "text-h1",
    "tabular-nums",
  ]) {
    assert.ok(view.includes(expected), `falta en wallet-topup-view: ${expected}`);
  }
  assert.equal(view.includes("dangerouslySetInnerHTML"), false);
  assert.equal(view.includes("innerHTML"), false);
  assert.equal(view.includes("router.replace"), false, "sin redirección automática");
  assert.equal(view.includes("router.push"), false, "sin redirección automática");
  assert.equal(view.includes("BINANCE_SAPI"), false);
  assert.equal(view.includes("binance-sapi"), false);
  assert.equal(view.includes("server-only"), false);
  assert.equal(view.includes("process.env"), false);
  assert.equal(view.includes("sendEmail"), false);
  assert.equal(view.includes("nodemailer"), false);
});

test("T5: módulos cliente de recarga no importan credenciales SAPI ni server-only", () => {
  const files = [
    "src/features/cuenta/lib/wallet-topup-poll.ts",
    "src/features/cuenta/lib/wallet-topup-presentation.ts",
    "src/features/cuenta/lib/wallet-topup-types.ts",
    "src/features/cuenta/components/wallet-topup-view.tsx",
  ];
  for (const file of files) {
    const source = read(file);
    for (const forbidden of [
      "BINANCE_SAPI",
      "binance-sapi-config",
      "binance-sapi-client",
      "server-only",
      "process.env",
      "dangerouslySetInnerHTML",
    ]) {
      assert.equal(source.includes(forbidden), false, `${file} contiene ${forbidden}`);
    }
  }
});

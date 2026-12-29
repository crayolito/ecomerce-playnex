/**
 * T6 — UI admin de la cola de revisión (pedidos + recargas): señales legibles,
 * acciones con motivo, paginación server-side, estados vacío/error/cargando y
 * ausencia de secretos/HTML crudo/literales visuales nuevos.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { loadComponent, renderToHtml, React } from "../home-editable/render-helper.mjs";
import {
  FRAUD_SIGNAL_CODES,
  fraudReviewReasonLabel,
  fraudSignalLabel,
  parseFraudReasonCodes,
  walletTopupStatusLabel,
} from "../../src/features/antifraud/admin/labels.ts";
import {
  formatFrozenRate,
  formatQueueDate,
  formatUsdtAmount,
  trimDecimal,
} from "../../src/features/antifraud/admin/format.ts";

const ROOT = new URL("../../", import.meta.url);
const read = (path: string): string => readFileSync(new URL(path, ROOT), "utf8");

const PAGE = read("src/app/(admin)/admin/configuracion/antifraude/page.tsx");
const QUEUE = read("src/features/admin/components/admin-fraud-review-queue.tsx");
const { AdminFraudReviewQueue, fraudQueueErrorMessage } = loadComponent(
  "src/features/admin/components/admin-fraud-review-queue.tsx",
);

const ORDER = {
  orderId: "11111111-1111-4111-8111-111111111111",
  publicCode: "ORD-20261223-0001",
  currency: "USD",
  total: "14.37",
  outcome: "retencion",
  kind: "assessment",
  score: 60,
  signalCodes: [
    "NEW_ACCOUNT_OR_EMAIL",
    "HIGH_VALUE",
    "MANUAL_REVIEW_AMOUNT",
    "IP_BLOCKED",
    "MULTI_ACCOUNT_IP",
    "MULTI_ACCOUNT_FINGERPRINT",
    "BURST_ORDERS",
    "FIRST_PURCHASE",
    "CRYPTO_PAYMENT",
    "ASSESSMENT_FAILED",
    "SKIPPED",
  ],
  amountBob: "100.00",
  decidedAt: "2026-12-22 10:00:00+00",
};

const TOPUP = {
  topupId: "22222222-2222-4222-8222-222222222222",
  userId: "33333333-3333-4333-8333-333333333333",
  userEmail: "ana@test.local",
  createdAt: "2026-12-22 11:00:00+00",
  amountBob: "100.00",
  amountUsd: "14.37",
  amountUsdtExpected: "14.37042",
  fxRateToBob: "6.960000",
  status: "review",
  reviewReason: "NEW_ACCOUNT_OR_EMAIL,HIGH_VALUE,BURST_ORDERS",
  createdIp: "203.0.113.10",
};

test("T6: la página carga ambas colas en el Server Component y mantiene configuración y listas", () => {
  assert.match(PAGE, /Promise\.all/);
  assert.match(PAGE, /listQueuePage\(/);
  assert.match(PAGE, /listTopupQueue\(/);
  assert.match(PAGE, /<AdminFraudReviewQueue/);
  assert.match(PAGE, /initialOrders=/);
  assert.match(PAGE, /initialTopups=/);
  assert.match(PAGE, /ordersError=/);
  assert.match(PAGE, /topupsError=/);
  assert.match(PAGE, /<AdminFraudSettingsView/);
  assert.match(PAGE, /<AdminFraudBlockedLists/);
  assert.match(PAGE, /getSession\(\)/);
  assert.match(PAGE, /if \(session\.role !== "admin"\) redirect\("\/"\)/);
});

test("T6: renderiza «Cola de revisión» con pedidos, recargas, señales y acciones", () => {
  const html = renderToHtml(
    React.createElement(AdminFraudReviewQueue, {
      initialOrders: { items: [ORDER], nextCursor: null },
      initialTopups: { items: [TOPUP], nextCursor: null },
    }),
  );
  assert.match(html, /Cola de revisión/);
  assert.match(html, /Pedidos en revisión/);
  assert.match(html, /Recargas en revisión/);

  // Pedido: identificación, fecha, moneda/total, equivalente Bs, puntaje y estado.
  assert.match(html, /ORD-20261223-0001/);
  assert.match(html, /2026-12-22/);
  assert.match(html, /USD · USD 14,37/);
  assert.match(html, /Bs 100,00/);
  assert.match(html, /USD 14,37/);
  assert.match(html, /Retención/);
  assert.match(html, />60</);

  // Señales traducidas a español (nunca el código crudo).
  for (const label of [
    "Cuenta nueva",
    "Monto alto",
    "Monto de revisión manual",
    "IP bloqueada",
    "Multi-cuenta por IP",
    "Multi-cuenta por dispositivo",
    "Ráfaga de pedidos",
    "Primera compra",
    "Pago con cripto",
    "Evaluación fallida",
    "Evaluación omitida",
  ]) {
    assert.ok(html.includes(label), `falta la señal legible ${label}`);
  }

  // Recarga: usuario (email + ID), montos, tasa, motivo, IP y estado.
  assert.match(html, /ana@test\.local/);
  assert.match(html, /33333333-3333-4333-8333-333333333333/);
  assert.match(html, /14\.37042 USDT/);
  assert.match(html, /6\.96 Bs\/USD/);
  assert.match(html, /Ráfaga de recargas/);
  assert.match(html, /IP de creación/);
  assert.match(html, /203\.0\.113\.10/);
  assert.match(html, /En revisión/);

  // Acciones aprobar/rechazar con etiquetas accesibles por fila.
  assert.equal((html.match(/>Aprobar</g) ?? []).length, 2);
  assert.equal((html.match(/>Rechazar</g) ?? []).length, 2);
  assert.match(html, /aria-label="Aprobar pedido ORD-20261223-0001"/);
  assert.match(html, /aria-label="Rechazar pedido ORD-20261223-0001"/);
  assert.match(html, /aria-label="Aprobar recarga de ana@test\.local"/);
  assert.match(html, /aria-label="Rechazar recarga de ana@test\.local"/);
  assert.match(html, /aria-live="polite"/);
  assert.match(html, /data-testid="admin-fraud-orders-queue"/);
  assert.match(html, /data-testid="admin-fraud-topups-queue"/);
});

test("T6: estados vacíos distinguen pedidos y recargas", () => {
  const html = renderToHtml(
    React.createElement(AdminFraudReviewQueue, {
      initialOrders: { items: [], nextCursor: null },
      initialTopups: { items: [], nextCursor: null },
    }),
  );
  assert.match(html, /No hay pedidos en revisión\./);
  assert.match(html, /No hay recargas en revisión\./);
  assert.doesNotMatch(html, />Ver más</);
});

test("T6: error de carga muestra alerta con Reintentar sin ocultar la otra cola", () => {
  const html = renderToHtml(
    React.createElement(AdminFraudReviewQueue, {
      initialOrders: null,
      ordersError: { code: "CATALOG_UNAVAILABLE", correlationId: "corr-order-123" },
      initialTopups: { items: [TOPUP], nextCursor: null },
      topupsError: null,
    }),
  );
  assert.match(html, /role="alert"/);
  assert.match(html, /Reintentar/);
  assert.match(html, /corr-order-123/);
  assert.match(html, /ana@test\.local/);
  assert.equal((html.match(/role="alert"/g) ?? []).length, 1);

  const forbidden = renderToHtml(
    React.createElement(AdminFraudReviewQueue, {
      initialOrders: null,
      ordersError: { code: "FORBIDDEN", correlationId: "corr-forbidden" },
      initialTopups: null,
      topupsError: { code: "UNAUTHENTICATED", correlationId: "corr-session" },
    }),
  );
  assert.match(forbidden, /No tenés permiso para revisar esta cola\./);
  assert.match(forbidden, /Tu sesión venció; volvé a iniciar sesión\./);
  assert.equal((forbidden.match(/role="alert"/g) ?? []).length, 2);
  assert.equal((forbidden.match(/>Reintentar</g) ?? []).length, 2);
});

test("T6: con cursor muestra Ver más accesible y el estado vacío no aparece", () => {
  const html = renderToHtml(
    React.createElement(AdminFraudReviewQueue, {
      initialOrders: { items: [ORDER], nextCursor: "cursor-orders" },
      initialTopups: { items: [TOPUP], nextCursor: "cursor-topups" },
    }),
  );
  assert.match(html, /aria-label="Ver más pedidos en revisión"/);
  assert.match(html, /aria-label="Ver más recargas en revisión"/);
  assert.equal((html.match(/>Ver más</g) ?? []).length, 2);
  assert.doesNotMatch(html, /No hay pedidos en revisión\./);
});

test("T6: fuente usa actions admin, paginación, motivo 3..500, tokens y sin secretos", () => {
  for (const action of [
    "listFraudQueueAction(",
    "approveFraudHoldAction(",
    "rejectFraudHoldAction(",
    "listFraudTopupQueueAction(",
    "approveFraudTopupAction(",
    "rejectFraudTopupAction(",
  ]) {
    assert.ok(QUEUE.includes(action), `${action} debe usarse en la cola`);
  }
  assert.match(QUEUE, /useTransition/);
  assert.match(QUEUE, /disabled=\{pending\}/);
  assert.match(QUEUE, /nextCursor/);
  assert.match(QUEUE, /cursor: nextCursor/);
  assert.match(QUEUE, /Motivo del rechazo/);
  assert.match(QUEUE, /maxLength=\{500\}/);
  assert.match(QUEUE, /Entre 3 y 500 caracteres/);
  assert.match(QUEUE, /aria-describedby=/);
  assert.match(QUEUE, /aria-busy=\{pending\}/);
  assert.match(QUEUE, /ADMIN_CTA_CLASS/);
  assert.match(QUEUE, /ADMIN_DANGER_CTA_CLASS/);
  assert.match(QUEUE, /ADMIN_INPUT_CLASS/);
  assert.match(QUEUE, /ADMIN_SUBGROUP_CLASS/);
  assert.match(QUEUE, /ConfigAlert/);
  assert.match(QUEUE, /ConfigGroup/);
  assert.doesNotMatch(QUEUE, /dangerouslySetInnerHTML/);
  assert.doesNotMatch(QUEUE, /#[0-9a-fA-F]{3,8}\b/);
  assert.doesNotMatch(
    QUEUE,
    /token_hash|tokenHash|raw_confirmation|rawConfirmation|provider_ref|providerRef/,
  );
  assert.doesNotMatch(QUEUE, /guestEmail|guest_email|shippingAddress/);
});

test("T6: etiquetas en español para todas las señales, estados y motivos", () => {
  assert.ok(FRAUD_SIGNAL_CODES.length >= 11);
  for (const code of FRAUD_SIGNAL_CODES) {
    const label = fraudSignalLabel(code, "order");
    assert.ok(label.length > 0);
    assert.notEqual(label, code, `${code} no debe mostrarse crudo`);
    assert.ok(fraudSignalLabel(code, "topup").length > 0);
  }
  assert.equal(fraudSignalLabel("BURST_ORDERS", "order"), "Ráfaga de pedidos");
  assert.equal(fraudSignalLabel("BURST_ORDERS", "topup"), "Ráfaga de recargas");
  assert.equal(fraudSignalLabel("FIRST_PURCHASE", "order"), "Primera compra");
  assert.equal(fraudSignalLabel("FIRST_PURCHASE", "topup"), "Primera recarga");
  assert.equal(fraudSignalLabel("NEW_ACCOUNT_OR_EMAIL", "order"), "Cuenta nueva");
  assert.equal(fraudSignalLabel("HIGH_VALUE", "order"), "Monto alto");
  assert.equal(fraudSignalLabel("UNKNOWN_CODE", "order"), "Otra señal de riesgo");

  assert.deepEqual(
    parseFraudReasonCodes("NEW_ACCOUNT_OR_EMAIL, HIGH_VALUE,NEW_ACCOUNT_OR_EMAIL,,"),
    ["NEW_ACCOUNT_OR_EMAIL", "HIGH_VALUE"],
  );
  assert.deepEqual(parseFraudReasonCodes(null), []);
  assert.equal(fraudReviewReasonLabel("assessment", "retencion"), "Retención");
  assert.equal(fraudReviewReasonLabel("assessment", "demora"), "Demora");
  assert.equal(fraudReviewReasonLabel("assessment_failed", "retencion"), "Evaluación fallida");
  assert.equal(walletTopupStatusLabel("review"), "En revisión");
  assert.equal(walletTopupStatusLabel("rejected"), "Rechazada");
  assert.equal(walletTopupStatusLabel("confirmed"), "Confirmada");
});

test("T6: formato de montos/tasas/fechas es estable y el helper de errores no filtra códigos crudos", () => {
  assert.equal(trimDecimal("14.37042000"), "14.37042");
  assert.equal(trimDecimal("6.96000000"), "6.96");
  assert.equal(trimDecimal("100.00"), "100");
  assert.equal(formatUsdtAmount("14.37042"), "14.37042 USDT");
  assert.equal(formatFrozenRate("6.960000"), "6.96 Bs/USD");
  assert.equal(formatQueueDate("2026-12-22 10:00:00+00"), "2026-12-22");

  assert.equal(
    fraudQueueErrorMessage(
      { code: "VALIDATION_FAILED", correlationId: "c1", fields: { reason: ["too_small"] } },
      "reject",
    ),
    "El motivo debe tener entre 3 y 500 caracteres.",
  );
  assert.equal(
    fraudQueueErrorMessage(
      { code: "VALIDATION_FAILED", correlationId: "c2", fields: { cursor: ["invalid"] } },
      "topup",
    ),
    "No se pudo continuar la paginación; recargá la lista.",
  );
  assert.equal(
    fraudQueueErrorMessage({ code: "FRAUD_REASON_REQUIRED", correlationId: "c3" }, "order"),
    "Ingresá un motivo de al menos 3 caracteres.",
  );
  assert.equal(
    fraudQueueErrorMessage({ code: "FRAUD_NOT_IN_HOLD", correlationId: "c4" }, "topup"),
    "La recarga ya no está en revisión; recargá la lista.",
  );
  assert.equal(
    fraudQueueErrorMessage({ code: "CATALOG_UNAVAILABLE", correlationId: "c5" }, "order"),
    "Catálogo no disponible · ref. c5",
  );
});

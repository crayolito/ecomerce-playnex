/**
 * AC-LP-12..14 — verificación estática del panel admin "Pagos tardíos":
 * allowlist en pantalla, motivo solo para `discarded`, payload sin montos,
 * y montaje perezoso en `/admin/pedidos`.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const panel = readFileSync(
  new URL("../../src/features/admin/components/admin-late-payments-panel.tsx", import.meta.url),
  "utf8",
);

test("AdminLatePaymentsPanel se monta en /admin/pedidos con paginación y acciones de resolución", () => {
  assert.match(panel, /Pagos tardíos/);
  assert.match(panel, /<DataTable/);
  assert.match(panel, /testId="admin-late-payments-table"/);
  assert.match(panel, /role="dialog"/);
  assert.match(panel, /aria-modal="true"/);
});

test("panel no calcula ni envía montos; motivo solo para descartar", () => {
  assert.match(panel, /resolution === "discarded" \?/);
  assert.match(panel, /Motivo del descarte/);
  assert.match(panel, /resolution === "discarded" && reason\.trim\(\)\.length === 0/);
});

test("panel: payload solo lleva id, resolución y motivo; nunca montos ni pedido/pago", () => {
  const callIndex = panel.indexOf("resolveLatePaymentAction(payload)");
  assert.ok(callIndex > 0);
  const payloadBlock = panel.slice(panel.indexOf("const payload ="), callIndex);
  assert.match(payloadBlock, /lateConfirmationId: item\.id/);
  assert.match(payloadBlock, /resolution/);
  assert.match(payloadBlock, /reason: reason\.trim\(\)/);
  assert.doesNotMatch(payloadBlock, /amount|orderId|paymentId|currency|publicCode/);
});

test("confirmación QR tardía informa conciliación y refresca la lista", () => {
  const qrPanel = readFileSync(
    new URL("../../src/features/admin/components/admin-pending-qr-panel.tsx", import.meta.url),
    "utf8",
  );
  assert.match(qrPanel, /Pago tardío registrado para conciliación/);
  assert.match(qrPanel, /result\.data\.outcome === "late_confirmed"/);
  assert.match(qrPanel, /await loadPage\(\)/);
  assert.doesNotMatch(qrPanel, /Pago tardío registrado para conciliación[\s\S]{0,120}pedido pagado/i);
});

test("panel: no muestra ni pide payload crudo, email, IP ni datos de entrega", () => {
  assert.doesNotMatch(panel, /raw_confirmation|rawConfirmation|qr_payload|qrPayload|checkout_url/);
  assert.doesNotMatch(panel, /guestEmail|guest_email|shippingAddress|ip_address/);
  assert.doesNotMatch(panel, /<input[^>]*type="number"/);
});

test("pedidos page: monta el panel en Suspense sin bloquear la tabla de pedidos", () => {
  const page = readFileSync(
    new URL("../../src/app/(admin)/admin/pedidos/page.tsx", import.meta.url),
    "utf8",
  );
  assert.match(page, /listLatePayments\(adminDeps\(\)\)/);
  assert.match(page, /<AdminLatePaymentsPanel/);
  assert.match(page, /<LatePaymentsFallback \/>/);
  assert.match(page, /Suspense fallback=\{<LatePaymentsFallback \/>\}/);
});

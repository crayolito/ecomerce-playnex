/**
 * AC-R2-4 — el panel y el QR usan el catálogo de copy y ocultan el reintento
 * cuando el servidor responde ORDER_NOT_PAYABLE.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const read = (relativePath: string) => readFileSync(join(root, relativePath), "utf8");

test("panel y QR no muestran mensaje genérico para ORDER_NOT_PAYABLE", () => {
  const panel = read("src/features/checkout/components/order-access-panel.tsx");
  const view = read("src/features/checkout/components/qr-payment-view.tsx");
  assert.equal(
    panel.includes("No pudimos reintentar el pago. Prueba de nuevo en unos segundos."),
    false,
  );
  assert.equal(
    view.includes("No pudimos reintentar el pago. Prueba de nuevo en unos segundos."),
    false,
  );
  assert.match(panel, /checkoutErrorCopy\(retryError\)/);
  assert.match(view, /checkoutErrorCopy\(retryError\)/);
  assert.match(panel, /\.action/);
  assert.match(view, /\.action/);
});

test("late_confirmed se muestra como confirmado tardío y el QR lo trata como cerrado", () => {
  const panel = read("src/features/checkout/components/order-access-panel.tsx");
  const view = read("src/features/checkout/components/qr-payment-view.tsx");
  const page = read("src/app/(shop)/checkout/pago/[token]/qr/page.tsx");
  assert.match(panel, /late_confirmed:\s*"confirmado tardío"/);
  assert.match(view, /CLOSED_STATUSES = new Set<PaymentStatus>\(\[[^\]]*"late_confirmed"/);
  assert.match(page, /payment\.status === "confirmed" \|\| payment\.status === "late_confirmed"/);
});

test("botón de reintento se oculta ante ORDER_NOT_PAYABLE", () => {
  const panel = read("src/features/checkout/components/order-access-panel.tsx");
  const view = read("src/features/checkout/components/qr-payment-view.tsx");
  assert.match(panel, /ORDER_NOT_PAYABLE/);
  assert.match(panel, /retryBlocked|notPayable/);
  assert.match(panel, /!retryBlocked|!notPayable/);
  assert.match(view, /ORDER_NOT_PAYABLE/);
  assert.match(view, /notPayable/);
});

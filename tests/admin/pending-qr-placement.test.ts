import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const ROOT = new URL("../../", import.meta.url);
const read = (path: string): string => readFileSync(new URL(path, ROOT), "utf8");

const PEDIDOS_PAGE = read("src/app/(admin)/admin/pedidos/page.tsx");
const PAGOS_PAGE = read("src/app/(admin)/admin/pagos/[method]/page.tsx");
const LEGACY_CONFIG_PAGE = read("src/app/(admin)/admin/configuracion/pagos/page.tsx");
const VIEW = read("src/features/admin/components/admin-payment-config-view.tsx");
const PANEL = read("src/features/admin/components/admin-pending-qr-panel.tsx");

test("F5: la cola «Pagos por confirmar» se carga en Suspense dentro del apartado de QR Boliviano", () => {
  assert.match(PAGOS_PAGE, /import \{ Suspense, type ReactNode \} from "react"/);
  assert.match(PAGOS_PAGE, /listPendingQrPayments\(adminDeps\(\)\)/);
  assert.match(PAGOS_PAGE, /<Suspense fallback=\{<PendingQrFallback \/>\}>/);
  assert.match(PAGOS_PAGE, /<AdminPendingQrPanel/);
  assert.match(PAGOS_PAGE, /pendingQr=\{/);
  assert.match(PAGOS_PAGE, /configurableMethod === "qr_bob"/);
  assert.match(VIEW, /pendingQr\?: ReactNode/);
  assert.match(VIEW, /\{pendingQr\}/);
  assert.match(LEGACY_CONFIG_PAGE, /paymentSectionHref\(DEFAULT_PAYMENT_SECTION_KEY\)/);
});

test("F5: /admin/pedidos ya no carga ni renderiza el panel QR", () => {
  assert.doesNotMatch(
    PEDIDOS_PAGE,
    /AdminPendingQrPanel|listPendingQrPayments|PendingQrData|PendingQrFallback|PendingQrLoadError|admin-pending-qr/,
  );
});

test("F5: se conservan data-testid admin-pending-qr y el flujo confirmQrBobPaymentAction", () => {
  assert.match(PANEL, /data-testid="admin-pending-qr"/);
  assert.match(PANEL, /confirmQrBobPaymentAction\(\{ paymentId: payment\.paymentId \}\)/);
  assert.match(PANEL, /listPendingQrPaymentsAction/);
});

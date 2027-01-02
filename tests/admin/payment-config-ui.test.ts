import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  bytesToHex,
  formatBytes,
  freshReauthCopyForScope,
  paymentConfigErrorCopy,
  paymentQrPreviewUrl,
} from "../../src/features/admin/lib/payment-config-ui.ts";

const ROOT = new URL("../../", import.meta.url);
const read = (path: string): string => readFileSync(new URL(path, ROOT), "utf8");

const MODAL = read("src/features/admin/components/admin-reauth-modal.tsx");
const PAGE = read("src/app/(admin)/admin/configuracion/pagos/page.tsx");
const METHOD_PAGE = read("src/app/(admin)/admin/pagos/[method]/page.tsx");
const VIEW = read("src/features/admin/components/admin-payment-config-view.tsx");
const LIB = read("src/features/admin/lib/payment-config-ui.ts");
const SIDEBAR = read("src/features/admin/components/admin-sidebar.tsx");
const ICONS = read("src/features/admin/components/admin-nav-icons.tsx");

test("NAV_ITEMS integra /admin/pagos como ítem raíz con icono del set", () => {
  assert.match(SIDEBAR, /href: "\/admin\/pagos"/);
  assert.doesNotMatch(SIDEBAR, /href: "\/admin\/configuracion\/pagos"/);
  assert.match(SIDEBAR, /AdminPaymentsIcon/);
  assert.match(ICONS, /export function AdminPaymentsIcon/);
});

test("configuración en el apartado de cada método; la ruta legacy /admin/configuracion/pagos redirige", () => {
  assert.match(PAGE, /getSession\(\)/);
  assert.match(PAGE, /redirect\("\/login"\)/);
  assert.match(PAGE, /redirect\("\/"\)/);
  assert.match(PAGE, /if \(session\.role !== "admin"\) redirect\("\/"\)/);
  assert.match(PAGE, /paymentSectionHref\(DEFAULT_PAYMENT_SECTION_KEY\)/);
  assert.doesNotMatch(PAGE, /AdminPaymentConfigView|getPaymentConfigView/);
  assert.match(METHOD_PAGE, /getSession\(\)/);
  assert.match(METHOD_PAGE, /getPaymentConfigView\(\{ db: getPool\(\), env: process\.env \}\)/);
  assert.match(METHOD_PAGE, /listPaymentQrVersions\(/);
  assert.match(METHOD_PAGE, /AdminPaymentConfigView/);
  assert.match(METHOD_PAGE, /onlyMethod=\{configurableMethod\}/);
  assert.match(METHOD_PAGE, /correlationId/);
  assert.match(METHOD_PAGE, /PAYMENT_CONFIG_UNAVAILABLE/);
  assert.match(VIEW, /onlyMethod: "binance_pay" \| "qr_bob"/);
});

test("modal re-auth: dialog accesible, focus trap, Esc, retorno de foco y Enter", () => {
  assert.match(MODAL, /role="dialog"/);
  assert.match(MODAL, /aria-modal="true"/);
  assert.match(MODAL, /aria-labelledby=\{titleId\}/);
  assert.match(MODAL, /event\.key === "Escape"/);
  assert.match(MODAL, /if \(!pending\) onClose\(\)/);
  assert.match(MODAL, /event\.key !== "Tab"/);
  assert.match(MODAL, /event\.shiftKey/);
  assert.match(MODAL, /previousFocusRef/);
  assert.match(MODAL, /previousFocusRef\.current\?\.focus\(\)/);
  assert.match(MODAL, /<form onSubmit=\{handleSubmit\}/);
  assert.match(MODAL, /<label htmlFor=\{passwordId\}/);
  assert.match(MODAL, /type="password"/);
  assert.match(MODAL, /autoComplete="current-password"/);
  assert.match(MODAL, /role="alert"/);
  assert.match(MODAL, /motion-reduce:transition-none/);
  assert.match(MODAL, /duration-150 ease-out/);
});

test("modal re-auth: PASSWORD_NOT_SET enlaza recuperación y nunca persiste/loguea secreto", () => {
  assert.match(MODAL, /PASSWORD_NOT_SET/);
  assert.match(MODAL, /\/recuperar-contrasena/);
  assert.match(MODAL, /requestPaymentConfigReauth\(\{ password, scope \}\)/);
  assert.doesNotMatch(MODAL, /localStorage|sessionStorage/);
  assert.doesNotMatch(MODAL, /console\.(log|info|warn|error|debug)/);
});

test("errores por código: título de catálogo, detail seguro y correlationId sólo en 5xx", () => {
  const unavailable = paymentConfigErrorCopy({ code: "PAYMENT_CONFIG_UNAVAILABLE", correlationId: "corr-1" });
  assert.equal(unavailable.code, "PAYMENT_CONFIG_UNAVAILABLE");
  assert.equal(unavailable.correlationId, "corr-1");
  assert.equal(unavailable.passwordNotSet, false);

  const conflict = paymentConfigErrorCopy({ code: "PAYMENT_CONFIG_CONFLICT", correlationId: "corr-2" });
  assert.equal(conflict.correlationId, null);
  assert.match(conflict.detail ?? "", /Recargá|Otra persona/);

  const locked = paymentConfigErrorCopy({ code: "REAUTH_LOCKED", correlationId: "corr-3", retryAfterSec: 42 });
  assert.equal(locked.retryAfterSec, 42);
  assert.match(locked.detail ?? "", /42 s/);

  const noPassword = paymentConfigErrorCopy({ code: "PASSWORD_NOT_SET", correlationId: "corr-4" });
  assert.equal(noPassword.passwordNotSet, true);
  assert.match(noPassword.detail ?? "", /Google/);
  assert.match(LIB, /defaultTitleForCode/);
  for (const scope of [
    "payment_credential:write",
    "payment_qr:upload",
    "payment_qr:publish",
    "payment_qr:rollback",
  ] as const) {
    assert.match(freshReauthCopyForScope(scope), /Confirmá tu contraseña/);
  }
});

test("helpers puros: preview admin-only y formatos", () => {
  assert.equal(
    paymentQrPreviewUrl("binance_pay", 3),
    "/api/admin/payment-config/qr/preview?methodCode=binance_pay&version=3",
  );
  assert.equal(bytesToHex(new Uint8Array([0, 15, 255]).buffer), "000fff");
  assert.equal(formatBytes(512), "512 B");
  assert.equal(formatBytes(2 * 1024 * 1024), "2.00 MB");
  assert.equal(formatBytes(0), "—");
});

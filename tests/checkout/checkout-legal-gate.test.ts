/**
 * S5/S6 — checkout bloqueado sin contrato legal y navegación con replace
 * conservando el estado de carga tras crear el pedido.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import {
  loadComponent,
  React,
  renderToHtml,
} from "../home-editable/render-helper.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const read = (relativePath: string) =>
  readFileSync(join(root, relativePath), "utf8");

const legalNotice = loadComponent(
  "src/features/checkout/components/checkout-legal-notice.tsx",
);

test("S5: contrato legal completo exige ambos enlaces publicados y utilizables", () => {
  const { hasCompleteLegalContract } = legalNotice;
  assert.equal(hasCompleteLegalContract("/terminos", "/privacidad"), true);
  assert.equal(hasCompleteLegalContract(null, "/privacidad"), false);
  assert.equal(hasCompleteLegalContract("/terminos", null), false);
  assert.equal(hasCompleteLegalContract("/terminos", "#"), false);
  assert.equal(hasCompleteLegalContract("javascript:alert(1)", "/privacidad"), false);

  const pending = renderToHtml(
    React.createElement(legalNotice.CheckoutLegalNotice, {
      termsHref: null,
      privacyHref: null,
    }),
  );
  assert.match(pending, /data-testid="checkout-legal-notice-pending"/);
});

test("S5: continuar y pagar quedan deshabilitados si falta el contrato legal", () => {
  const checkoutView = read(
    "src/features/checkout/components/checkout-view-client.tsx",
  );
  assert.match(
    checkoutView,
    /hasCompleteLegalContract\(termsHref, privacyHref\)/,
  );
  assert.match(
    checkoutView,
    /!hasUnavailable &&\s+legalContractReady/,
  );
  assert.match(checkoutView, /disabled=\{!canPay\}/);

  const payment = read(
    "src/features/checkout/components/checkout-payment-client.tsx",
  );
  assert.match(payment, /hasCompleteLegalContract\(termsHref, privacyHref\)/);
  assert.match(payment, /captchaOk &&\s+legalContractReady/);
  assert.match(payment, /disabled=\{!canSubmit\}/);
  assert.match(payment, /if \(!canSubmit \|\| !selectedId \|\| !cart\) return;/);
});

test("S6: post-create navega con replace y no resetea el estado de carga", () => {
  const payment = read(
    "src/features/checkout/components/checkout-payment-client.tsx",
  );
  assert.match(payment, /router\.replace\(`\/checkout\/pago\/\$\{token\}\/qr`\)/);
  assert.match(payment, /router\.replace\(`\/pedido\/\$\{token\}`\)/);
  assert.equal(payment.includes("router.push("), false);
  assert.match(payment, /let navigating = false;/);
  assert.match(payment, /if \(!navigating\) setSubmitting\(false\);/);
  assert.match(payment, /if \(cart\.lines\.length === 0 && !submitting\)/);
});

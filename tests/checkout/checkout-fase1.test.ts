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
import {
  loadEnabledPaymentMethodRows,
  toCheckoutPaymentMethods,
  toHomePaymentMethodItems,
} from "../../src/features/checkout/lib/enabled-payment-methods.ts";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const read = (relativePath: string) => readFileSync(join(root, relativePath), "utf8");

const { CheckoutStepper } = loadComponent(
  "src/features/checkout/components/checkout-stepper.tsx",
);
const { GoogleAuthButton } = loadComponent(
  "src/features/auth-pages/components/google-auth-button.tsx",
);

test("UI-017: checkout usa GoogleAuthButton con retorno a /checkout solo si está configurado", () => {
  const account = read("src/features/checkout/components/account-step.tsx");
  assert.match(account, /GoogleAuthButton returnTo="\/checkout"/);
  assert.match(account, /googleAvailable \?/);
  const checkoutPage = read("src/app/(shop)/checkout/page.tsx");
  assert.match(checkoutPage, /googleOAuthConfig\(\) !== null/);
  assert.match(checkoutPage, /googleAvailable=\{googleAvailable\}/);
  const button = read(
    "src/features/auth-pages/components/google-auth-button.tsx",
  );
  assert.match(button, /new URLSearchParams\(\{ intent, returnTo \}\)/);
  assert.match(button, /\/api\/auth\/google\/start\?\$\{params\.toString\(\)\}/);
  assert.match(button, /\/api\/auth\/google\/start\?intent=\$\{intent\}/);
  const html = renderToHtml(
    React.createElement(GoogleAuthButton, { returnTo: "/checkout" }),
  );
  assert.match(html, /Continuar con Google/);
});

test("UI-018: stepper visible y CTAs con monto y método", () => {
  const step1 = renderToHtml(React.createElement(CheckoutStepper, { current: 1 }));
  assert.match(step1, /Datos/);
  assert.match(step1, /Pago/);
  assert.match(step1, /Confirmación/);
  assert.match(step1, /aria-current="step"[^>]*>[\s\S]*?Datos/);
  const step2 = renderToHtml(React.createElement(CheckoutStepper, { current: 2 }));
  assert.match(step2, /aria-current="step"[^>]*>[\s\S]*?Pago/);
  assert.match(
    read("src/features/checkout/components/checkout-view-client.tsx"),
    /Ir al pago · \{formatCents\(subtotalCentavos, currency\)\}/,
  );
  const payment = read("src/features/checkout/components/checkout-payment-client.tsx");
  assert.match(payment, /`Pagar \$\{amountLabel\} con \$\{selectedMethod\.name\}`/);
  assert.match(payment, /<CheckoutStepper current=\{2\} \/>/);
  assert.match(read("src/features/checkout/components/order-access-panel.tsx"), /<CheckoutStepper current=\{3\} \/>/);
});

test("UI-020: métodos de pago salen de payment_methods habilitados y sin placeholders", async () => {
  let sql = "";
  const rows = await loadEnabledPaymentMethodRows({
    query: async (text: string) => {
      sql = String(text);
      return {
        rows: [
          { code: "qr_bob", display_name: "QR en Bolivianos", currency: "BOB", position: 1 },
          { code: "wallet", display_name: "Saldo de la tienda", currency: "BOB", position: 2 },
          { code: "binance_pay", display_name: "Binance Pay", currency: "USDT", position: 3 },
        ],
      };
    },
  } as never);
  assert.match(sql, /FROM payment_methods/);
  assert.match(sql, /is_enabled = true/);
  assert.match(sql, /ORDER BY position ASC, code ASC/);
  assert.equal(rows.length, 3);

  // Etapa B: los pedidos nuevos son USD; el checkout ofrece sus rieles
  // (`wallet`/`binance_pay`) aunque el cliente esté en vista BOB, y nunca `qr_bob`.
  const checkout = toCheckoutPaymentMethods(rows);
  assert.deepEqual(
    checkout.map((m) => m.id),
    ["wallet", "binance-pay"],
  );
  assert.equal(checkout.every((m) => m.currencies.includes("USD")), true);
  assert.equal(checkout.some((m) => m.id === "qr-boliviano"), false);
  assert.equal(checkout.some((m) => m.icon.kind === "image"), false);
  const checkoutPage = read("src/app/(shop)/checkout/pago/page.tsx");
  assert.match(checkoutPage, /toCheckoutPaymentMethods\(paymentMethodRows\)/);
  assert.doesNotMatch(checkoutPage, /toCheckoutPaymentMethods\([^)]*currency/);
  const home = toHomePaymentMethodItems(rows);
  // S3: qr_bob queda oculto para el comprador aunque esté habilitado en BD.
  assert.deepEqual(
    home.map((m) => m.id),
    ["wallet", "binance_pay"],
  );
  assert.equal(home.some((m) => m.id === "qr_bob"), false);
  assert.equal(home.every((m) => m.imageSrc === ""), true);

  const homeData = read("data/shop-home.ts");
  assert.equal(homeData.includes("Transferencia"), false);
  assert.equal(homeData.includes("Tarjeta"), false);
  assert.equal(homeData.includes("/placeholders/pay-"), false);
  assert.equal(read("data/checkout-pago.ts").includes("/placeholders/pay-"), false);
  const chip = read("src/features/shop-home/components/payment-methods.tsx");
  assert.equal(chip.includes("next/image"), false);
  assert.match(chip, /data-testid="payment-method-chip"/);
});

test("UI-036: radiogroup de pago con roving tabindex y flechas/Home/End", () => {
  const client = read("src/features/checkout/components/checkout-payment-client.tsx");
  assert.match(client, /tabIndex=\{index === rovingIndex \? 0 : -1\}/);
  assert.match(client, /event\.key === "ArrowDown" \|\| event\.key === "ArrowRight"/);
  assert.match(client, /event\.key === "ArrowUp" \|\| event\.key === "ArrowLeft"/);
  assert.match(client, /event\.key === "Home"/);
  assert.match(client, /event\.key === "End"/);
  assert.match(client, /selectMethodAt\(nextIndex\)/);
  const card = read("src/features/checkout/components/payment-method-card.tsx");
  assert.match(card, /role="radio"/);
  assert.match(card, /aria-checked=\{selected\}/);
  assert.match(card, /tabIndex=\{tabIndex\}/);
  assert.match(card, /onKeyDown=\{onKeyDown\}/);
});

/**
 * U7 — vista estática de QR fijo y ruteo de checkout (AC-PC-19/21/29):
 * imagen `<img>` con URL determinística, sin HTML crudo; qr_bob conserva su
 * flujo de payload de texto y reintento.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const read = (relativePath: string) =>
  readFileSync(join(root, relativePath), "utf8");

test("U7: QrCodeDisplay renderiza <img> para fixedQr y mantiene el payload para qr_bob", () => {
  const source = read("src/features/checkout/components/qr-code-display.tsx");
  assert.match(source, /fixedQr/);
  assert.match(source, /<img/);
  assert.match(source, /src=\{fixedQr\.src\}/);
  assert.match(source, /alt="Código QR para realizar el pago"/);
  assert.match(source, /width=\{320\}/);
  assert.match(source, /height=\{320\}/);
  assert.match(source, /displayPayload/);
  assert.equal(source.includes("dangerouslySetInnerHTML"), false);
});

test("U7: QrPaymentView muestra instrucciones de QR fijo y reintenta el método real", () => {
  const source = read("src/features/checkout/components/qr-payment-view.tsx");
  assert.match(source, /FIXED_QR_INSTRUCTIONS/);
  assert.match(source, /fixedQr=\{fixedQr\}/);
  assert.match(source, /methodCode/);
  assert.match(source, /body: JSON\.stringify\(\{ methodCode \}\)/);
  assert.equal(source.includes('methodCode: "qr_bob"'), false);
  assert.match(source, /Pago con Binance Pay/);
  assert.match(source, /Pago con QR Boliviano/);
  assert.equal(source.includes("dangerouslySetInnerHTML"), false);
});

test("U7: la página QR admite binance_pay con fixedQr y valida vencimiento/confirmado", () => {
  const source = read("src/app/(shop)/checkout/pago/[token]/qr/page.tsx");
  assert.match(source, /payment\?\.methodCode === "binance_pay" && payment\.fixedQr !== null/);
  assert.match(source, /payment\.methodCode !== "qr_bob" && !hasFixedQr/);
  assert.match(source, /fixedQr=\{payment\.fixedQr\}/);
  assert.match(source, /methodCode=\{payment\.methodCode\}/);
  assert.match(source, /payment\.status === "confirmed"/);
  assert.equal(source.includes("dangerouslySetInnerHTML"), false);
});

test("U7: order-access-panel y checkout-payment-client enrutan fixed QR a la pantalla QR", () => {
  const panel = read("src/features/checkout/components/order-access-panel.tsx");
  assert.match(panel, /next\.methodCode === "qr_bob" \|\| next\.fixedQr !== null/);
  assert.match(panel, /\/checkout\/pago\/\$\{encodeURIComponent\(token\)\}\/qr/);

  const client = read(
    "src/features/checkout/components/checkout-payment-client.tsx",
  );
  assert.match(client, /fixedQrBinance/);
  assert.match(client, /result\.startPayment\.providerRef === null/);
  // S6: la navegación post-create usa replace (no push).
  assert.match(client, /router\.replace\(`\/checkout\/pago\/\$\{token\}\/qr`\)/);
  assert.match(client, /router\.replace\(`\/pedido\/\$\{token\}`\)/);
  assert.equal(client.includes("router.push("), false);
});

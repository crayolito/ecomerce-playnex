/**
 * AC-R3-1 — en estado expirado no hay "Reintentar pago": se ofrece "Volver a
 * comprar" y `RETRYABLE` solo contiene pending_payment.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const read = (relativePath: string) => readFileSync(join(root, relativePath), "utf8");

test("OrderAccessPanel no ofrece reintento para expired", () => {
  const panel = read("src/features/checkout/components/order-access-panel.tsx");
  assert.match(panel, /const RETRYABLE = new Set\(\["pending_payment"\]\)/);
  assert.equal(/RETRYABLE = new Set\(\[[^\]]*"expired"/.test(panel), false);
  assert.match(panel, /order\.status === "expired"/);
  assert.match(panel, /RepurchaseButton/);
});

test("QrPaymentView no ofrece reintento para expired", () => {
  const view = read("src/features/checkout/components/qr-payment-view.tsx");
  assert.equal(/expired\s*\?\s*\([\s\S]*Reintentar pago/.test(view), false);
  assert.match(view, /RepurchaseButton/);
  assert.match(view, /orderStatus === "expired"/);
  assert.match(view, /!notPayable/);
});

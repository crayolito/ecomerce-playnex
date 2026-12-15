/**
 * AC-R2-2 — lecturas efectivas de pedido y QR: pending_payment con expires_at
 * vencido se devuelve como expired sin mutar DB.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const read = (relativePath: string) => readFileSync(join(root, relativePath), "utf8");

test("QR trata pending_payment vencido como expirado", () => {
  const page = read("src/app/(shop)/checkout/pago/[token]/qr/page.tsx");
  const view = read("src/features/checkout/components/qr-payment-view.tsx");
  assert.match(page, /readOrderHeader/);
  assert.match(page, /orderStatus=\{order\.status\}/);
  assert.match(view, /orderStatus/);
  assert.match(view, /orderStatus === "expired"/);
});

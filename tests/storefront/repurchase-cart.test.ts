/**
 * AC-R3-3/4 — repoblar el carrito con addLine: fusión, topes, navegación,
 * aviso accesible y re-cotización server (el display del cliente no manda).
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import {
  emptyCart,
  lineKey,
  MAX_LINES,
  MAX_QTY_PER_LINE,
  toCreateOrderLines,
  type CartState,
} from "../../src/features/cart-view/lib/cart-state.ts";
import {
  addRepurchaseLines,
  repurchaseNavigationTarget,
} from "../../src/features/checkout/lib/repurchase-cart.ts";
import type { RepurchaseLine } from "../../src/features/checkout/lib/repurchase-contract.ts";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const read = (relativePath: string) => readFileSync(join(root, relativePath), "utf8");

function line(variantId: string, quantity: number, inputData: Record<string, string> = {}): RepurchaseLine {
  return {
    variantId,
    quantity,
    inputData,
    display: {
      productId: null,
      productTitle: `P-${variantId}`,
      variantName: "v1",
      imageUrl: "/brand/logo.jpeg",
      unitPriceAmount: "12.50",
    },
  };
}

test("repurchase agrega líneas y navega a /carrito", () => {
  const { state, addedCount } = addRepurchaseLines(emptyCart(), [line("v1", 2), line("v2", 1)]);
  assert.equal(addedCount, 2);
  assert.equal(state.lines.length, 2);
  assert.equal(state.lines[0].quantity, 2);
  assert.equal(repurchaseNavigationTarget(addedCount), "/carrito");
  const button = read("src/features/checkout/components/repurchase-button.tsx");
  assert.match(button, /router\.push\("\/carrito"\)/);
  assert.match(button, /\/repurchase/);
  assert.match(button, /addLine/);
});

test("repurchase fusiona cantidad y respeta topes", () => {
  const existing = addRepurchaseLines(emptyCart(), [line("v1", 4), line("v9", 1)]).state;
  const merged = addRepurchaseLines(existing, [line("v1", 9), line("v2", 3)]);
  const v1 = merged.state.lines.find((l) => l.variantId === "v1");
  assert.equal(v1?.quantity, MAX_QTY_PER_LINE);
  const v9 = merged.state.lines.find((l) => l.variantId === "v9");
  assert.ok(v9, "líneas distintas del carrito se preservan");
  assert.equal(merged.state.lines.length, 3);

  const fullLines: CartState = {
    version: 1,
    updatedAt: new Date(0).toISOString(),
    lines: Array.from({ length: MAX_LINES }, (_, i) => ({
      variantId: `full-${i}`,
      quantity: 1,
      inputData: {},
      display: {
        productId: null,
        productTitle: `Full ${i}`,
        variantName: "v1",
        imageUrl: "/brand/logo.jpeg",
        unitPriceAmount: "1.00",
      },
    })),
  };
  const over = addRepurchaseLines(fullLines, [line("new-line", 1)]);
  assert.equal(over.state.lines.length, MAX_LINES);
  assert.equal(over.addedCount, 0);
  assert.equal(over.state.lines.some((l) => l.variantId === "new-line"), false);
  // Misma clave variantId + inputData: distinto inputData es otra línea.
  const distinctInput = addRepurchaseLines(emptyCart(), [
    line("v1", 1, { email: "a@b.c" }),
    line("v1", 1, { email: "x@y.z" }),
  ]);
  assert.equal(distinctInput.state.lines.length, 2);
  assert.notEqual(
    lineKey(distinctInput.state.lines[0]),
    lineKey(distinctInput.state.lines[1]),
  );
});

test("repurchase sin líneas muestra aviso y no navega", () => {
  const { addedCount } = addRepurchaseLines(emptyCart(), []);
  assert.equal(addedCount, 0);
  assert.equal(repurchaseNavigationTarget(addedCount), null);
  const button = read("src/features/checkout/components/repurchase-button.tsx");
  assert.match(button, /role="alert"/);
  assert.match(button, /skippedCount/);
  const target = repurchaseNavigationTarget(0);
  assert.equal(target, null);
});

test("botón deshabilitado durante recompra", () => {
  const button = read("src/features/checkout/components/repurchase-button.tsx");
  assert.match(button, /disabled=\{loading\}/);
  assert.match(button, /setLoading\(true\)/);
  assert.match(button, /Volver a comprar/);
});

test("OrderAccessPanel y QrPaymentView muestran Volver a comprar solo en expired", () => {
  const panel = read("src/features/checkout/components/order-access-panel.tsx");
  const view = read("src/features/checkout/components/qr-payment-view.tsx");
  assert.match(panel, /order\.status === "expired"[\s\S]*<RepurchaseButton/);
  assert.match(view, /expired[\s\S]*<RepurchaseButton/);
});

test("recompra no confía en display del cliente (usa quote/create server)", () => {
  const { state } = addRepurchaseLines(emptyCart(), [
    { ...line("v1", 2), display: { ...line("v1", 2).display, unitPriceAmount: "0.01" } },
  ]);
  const payload = toCreateOrderLines(state);
  assert.deepEqual(payload, [{ variantId: "v1", quantity: 2, inputData: {} }]);
  for (const key of Object.keys(payload[0])) {
    assert.ok(["variantId", "quantity", "inputData"].includes(key));
  }
  const button = read("src/features/checkout/components/repurchase-button.tsx");
  assert.equal(button.includes("unitPriceAmount"), false);
  assert.match(button, /addLine/);
});

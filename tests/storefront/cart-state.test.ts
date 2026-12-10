/**
 * U2 — estado puro del carrito (AC-SF-01, AC-SF-02, lado cliente de AC-SF-03).
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  CART_STORAGE_KEY,
  MAX_LINES,
  MAX_QTY_PER_LINE,
  addLine,
  clearCart,
  emptyCart,
  estimateTotals,
  lineKey,
  readCartState,
  removeLine,
  setQuantity,
  toCreateOrderLines,
  type CartLineInput,
} from "../../src/features/cart-view/lib/cart-state.ts";

function lineInput(overrides: Partial<CartLineInput> = {}): CartLineInput {
  return {
    variantId: "variant-1",
    quantity: 1,
    inputData: { email: "a@b.com" },
    display: {
      productId: "product-1",
      productTitle: "Gift Card",
      variantName: "$25",
      imageUrl: "/x.svg",
      unitPriceAmount: "25.00",
    },
    ...overrides,
  };
}

test("clave de línea: variante + inputData ordenado (sin importar el orden de claves)", () => {
  const a = lineKey({ variantId: "v1", inputData: { email: "x", nombre: "y" } });
  const b = lineKey({ variantId: "v1", inputData: { nombre: "y", email: "x" } });
  const c = lineKey({ variantId: "v2", inputData: { email: "x", nombre: "y" } });
  assert.equal(a, b);
  assert.notEqual(a, c);
});

test("addLine suma cantidades de la misma variante con el mismo inputData", () => {
  const state = addLine(addLine(emptyCart(), lineInput()), lineInput({ quantity: 2 }));
  assert.equal(state.lines.length, 1);
  assert.equal(state.lines[0]?.quantity, 3);
});

test("addLine no mezcla la misma variante con datos de entrega distintos", () => {
  const state = addLine(
    emptyCart(),
    lineInput(),
  );
  const next = addLine(state, lineInput({ inputData: { email: "otro@b.com" } }));
  assert.equal(next.lines.length, 2);
});

test("addLine respeta MAX_QTY_PER_LINE", () => {
  const state = addLine(emptyCart(), lineInput({ quantity: MAX_QTY_PER_LINE }));
  const next = addLine(state, lineInput({ quantity: 5 }));
  assert.equal(next.lines[0]?.quantity, MAX_QTY_PER_LINE);
});

test("addLine no supera MAX_LINES ni rompe la cantidad inválida", () => {
  let state = emptyCart();
  for (let index = 0; index < MAX_LINES; index += 1) {
    state = addLine(state, lineInput({ variantId: `v-${index}` }));
  }
  assert.equal(state.lines.length, MAX_LINES);
  const overflow = addLine(state, lineInput({ variantId: "v-extra" }));
  assert.equal(overflow.lines.length, MAX_LINES);

  const invalidQty = addLine(emptyCart(), lineInput({ quantity: Number.NaN }));
  assert.equal(invalidQty.lines[0]?.quantity, 1);
});

test("setQuantity acota a [1, MAX_QTY_PER_LINE] y es no-op con clave inexistente", () => {
  const state = addLine(emptyCart(), lineInput());
  const key = lineKey(state.lines[0]!);
  assert.equal(setQuantity(state, key, 0).lines[0]?.quantity, 1);
  assert.equal(setQuantity(state, key, 99).lines[0]?.quantity, MAX_QTY_PER_LINE);
  assert.equal(setQuantity(state, "no-existe", 5), state);
});

test("removeLine y clearCart no mutan el estado recibido", () => {
  const state = addLine(emptyCart(), lineInput());
  const key = lineKey(state.lines[0]!);
  const removed = removeLine(state, key);
  assert.equal(state.lines.length, 1);
  assert.equal(removed.lines.length, 0);
  assert.equal(clearCart(state).lines.length, 0);
});

test("toCreateOrderLines no expone precio ni display", () => {
  const state = addLine(emptyCart(), lineInput());
  const lines = toCreateOrderLines(state);
  assert.deepEqual(lines, [
    { variantId: "variant-1", quantity: 1, inputData: { email: "a@b.com" } },
  ]);
  assert.equal("display" in lines[0]!, false);
});

test("estimateTotals calcula centavos desde unitPriceAmount (solo display)", () => {
  const state = addLine(
    addLine(emptyCart(), lineInput({ quantity: 2 })),
    lineInput({
      variantId: "v2",
      inputData: {},
      display: {
        productId: null,
        productTitle: "Otro",
        variantName: "$10.50",
        imageUrl: "/y.svg",
        unitPriceAmount: "10.50",
      },
    }),
  );
  const estimate = estimateTotals(state);
  assert.equal(estimate.subtotalCentavos, 2 * 2500 + 1050);
  assert.equal(estimate.itemCount, 3);
  assert.equal(estimate.lineCount, 2);
});

test("readCartState nunca lanza: nulo, JSON roto y versión desconocida → vacío", () => {
  for (const raw of [null, "", "{", "null", "[]", '{"version":2,"lines":[]}']) {
    const state = readCartState(raw);
    assert.equal(state.version, 1);
    assert.deepEqual(state.lines, []);
  }
});

test("readCartState migra una v1 vieja con currency descartándolo", () => {
  const raw = JSON.stringify({
    version: 1,
    currency: "USD",
    updatedAt: "2026-01-01T00:00:00.000Z",
    lines: [
      {
        variantId: "variant-1",
        quantity: 2,
        inputData: { email: "a@b.com" },
        display: {
          productId: "p1",
          productTitle: "Gift",
          variantName: "$25",
          imageUrl: "/x.svg",
          unitPriceAmount: "25.00",
        },
      },
    ],
  });
  const state = readCartState(raw);
  assert.equal(state.lines.length, 1);
  assert.equal(state.lines[0]?.quantity, 2);
  assert.equal("currency" in state, false);
  assert.equal("currency" in state.lines[0]!, false);
});

test("readCartState descarta el carrito entero ante una línea inválida", () => {
  const cases = [
    { variantId: "", quantity: 1, inputData: {}, display: {} },
    { variantId: "v", quantity: 0, inputData: {}, display: {} },
    { variantId: "v", quantity: 2.5, inputData: {}, display: {} },
    { variantId: "v", quantity: 1, inputData: null, display: {} },
    {
      variantId: "v",
      quantity: 1,
      inputData: {},
      display: { productTitle: "x", variantName: "y", imageUrl: "z", unitPriceAmount: "1.234" },
    },
  ];
  for (const line of cases) {
    const state = readCartState(
      JSON.stringify({ version: 1, lines: [line], updatedAt: "2026-01-01T00:00:00.000Z" }),
    );
    assert.deepEqual(state.lines, []);
  }
});

test("round-trip JSON conserva líneas y datos de entrega", () => {
  const state = addLine(emptyCart(), lineInput({ quantity: 3 }));
  const parsed = readCartState(JSON.stringify(state));
  assert.deepEqual(parsed.lines, state.lines);
  assert.equal(CART_STORAGE_KEY, "pnx.cart.v1");
});

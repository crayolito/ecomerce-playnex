/**
 * U7/T26 — smoke del CTA del PDP (AC-SF-22): agregar → persistir → releer carrito.
 * El navegador real no corre en este worktree (turbopack no resuelve `node_modules`
 * symlinkeado), así que se cubre el mismo camino con el helper puro + storage real.
 */
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { productDetailMocks } from "../../data/product-detail.ts";
import {
  addLine,
  emptyCart,
} from "../../src/features/cart-view/lib/cart-state.ts";
import {
  readStoredCart,
  writeStoredCart,
} from "../../src/features/cart-view/lib/cart-storage.ts";
import { buildPdpCartLine } from "../../src/features/product-detail/lib/build-pdp-cart-line.ts";
import type { RequiredField } from "../../data/product-detail.types.ts";

type FakeStorage = {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
};

function memoryStorage(): FakeStorage {
  const data = new Map<string, string>();
  return {
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => {
      data.set(key, value);
    },
    removeItem: (key) => {
      data.delete(key);
    },
  };
}

const original = Object.getOwnPropertyDescriptor(globalThis, "localStorage");

before(() => {
  Object.defineProperty(globalThis, "localStorage", {
    value: memoryStorage(),
    configurable: true,
    writable: true,
  });
});

after(() => {
  if (original) {
    Object.defineProperty(globalThis, "localStorage", original);
  } else {
    Reflect.deleteProperty(globalThis, "localStorage");
  }
});

function giftProduct() {
  const product = productDetailMocks.products.find((p) => p.id === "prod-gift");
  assert.ok(product, "mock prod-gift presente");
  return product;
}

function giftVariant() {
  const product = giftProduct();
  const variant = product.variants[0];
  assert.ok(variant);
  return { product, variant };
}

test("PDP: arma la línea con variante, campos requeridos y precio de display", () => {
  const { product, variant } = giftVariant();
  assert.ok(variant.price);
  const fields = variant.requiredFields ?? product.requiredFields;
  const filled = Object.fromEntries(fields.map((field) => [field.id, `  ${field.id}-valor  `]));

  const line = buildPdpCartLine({ product, variant, quantity: 2, fieldValues: filled, fields });
  assert.ok(line);
  assert.equal(line.variantId, variant.id);
  assert.equal(line.quantity, 2);
  assert.equal(line.display.productId, "prod-gift");
  assert.equal(line.display.unitPriceAmount, variant.price.amount);
  assert.deepEqual(
    line.inputData,
    Object.fromEntries(fields.map((field) => [field.id, `${field.id}-valor`])),
  );
});

test("PDP: campo requerido vacío bloquea la línea; opcionales vacíos no viajan", () => {
  const { product, variant } = giftVariant();
  const fields = variant.requiredFields ?? product.requiredFields;
  const partial = Object.fromEntries(
    fields.map((field, index) => [field.id, index === 0 ? `${field.id}-valor` : "   "]),
  );
  assert.equal(
    buildPdpCartLine({ product, variant, quantity: 1, fieldValues: partial, fields }),
    null,
  );

  const optionalFields = fields.map((field, index) => ({
    ...field,
    required: index === 0,
  }));
  const line = buildPdpCartLine({
    product,
    variant,
    quantity: 1,
    fieldValues: partial,
    fields: optionalFields,
  });
  assert.ok(line);
  assert.deepEqual(Object.keys(line.inputData), [fields[0].id]);
});

test("PDP: campos manuales exigen presencia pero no validan formato de email ni número", () => {
  const { product, variant } = giftVariant();
  const fields: RequiredField[] = [
    { id: "contact_email", label: "Correo", required: true, inputType: "email" },
    { id: "amount", label: "Monto", required: true, inputType: "number" },
  ];
  const line = buildPdpCartLine({
    product,
    variant,
    quantity: 1,
    fieldValues: { contact_email: "no-es-un-email", amount: "doce" },
    fields,
  });
  assert.ok(line);
  assert.deepEqual(line.inputData, {
    contact_email: "no-es-un-email",
    amount: "doce",
  });
  assert.equal(
    buildPdpCartLine({
      product,
      variant,
      quantity: 1,
      fieldValues: { contact_email: "no-es-un-email", amount: "   " },
      fields,
    }),
    null,
  );
});

test("PDP: sin variante, sin precio o cantidad inválida → no agrega nada", () => {
  const { product, variant } = giftVariant();
  const base = { product, quantity: 1, fieldValues: {}, fields: [] };
  assert.equal(buildPdpCartLine({ ...base, variant: null }), null);
  assert.equal(
    buildPdpCartLine({ ...base, variant: { ...variant, price: null } }),
    null,
  );
  assert.equal(buildPdpCartLine({ ...base, variant, quantity: 0 }), null);
});

test("PDP → carrito: la línea sobrevive a la recarga (localStorage)", () => {
  const { product, variant } = giftVariant();
  const fields = variant.requiredFields ?? product.requiredFields;
  const filled = Object.fromEntries(fields.map((field) => [field.id, `${field.id}-valor`]));
  const line = buildPdpCartLine({ product, variant, quantity: 1, fieldValues: filled, fields });
  assert.ok(line);

  const afterAdd = addLine(emptyCart(), line);
  assert.ok(writeStoredCart(afterAdd), "debe persistir en storage");

  // "Navegación + recarga de /carrito": se lee el storage de cero.
  const reloaded = readStoredCart();
  assert.equal(reloaded.lines.length, 1);
  assert.equal(reloaded.lines[0].variantId, variant.id);
  assert.deepEqual(reloaded.lines[0].inputData, line.inputData);
});

test("S7: the hidden-variant flag reaches the stored cart line only when set", () => {
  const { product, variant } = giftVariant();
  const base = { variant, quantity: 1, fieldValues: {}, fields: [] };
  const plain = buildPdpCartLine({ ...base, product });
  assert.ok(plain);
  assert.equal("hideVariant" in plain.display, false);
  const hidden = buildPdpCartLine({ ...base, product: { ...product, hideVariant: true } });
  assert.ok(hidden);
  assert.equal(hidden.display.hideVariant, true);
  assert.equal(hidden.display.variantName, variant.name);
  assert.ok(writeStoredCart(addLine(emptyCart(), hidden)));
  assert.equal(readStoredCart().lines[0].display.hideVariant, true);
});

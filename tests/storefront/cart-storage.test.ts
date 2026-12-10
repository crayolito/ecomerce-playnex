/**
 * U2 — adaptador de storage del carrito: SSR, JSON inválido y cuota (AC-SF-02).
 */
import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import { CART_STORAGE_KEY, addLine, emptyCart } from "../../src/features/cart-view/lib/cart-state.ts";
import {
  readStoredCart,
  subscribeStoredCart,
  writeStoredCart,
} from "../../src/features/cart-view/lib/cart-storage.ts";

type FakeStorage = {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
};

const original = Object.getOwnPropertyDescriptor(globalThis, "localStorage");

function setStorage(value: FakeStorage | undefined): void {
  Object.defineProperty(globalThis, "localStorage", {
    value,
    configurable: true,
    writable: true,
  });
}

function memoryStorage(initial: Record<string, string> = {}): FakeStorage {
  const data = new Map(Object.entries(initial));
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

beforeEach(() => {
  setStorage(undefined);
});

afterEach(() => {
  if (original) {
    Object.defineProperty(globalThis, "localStorage", original);
  } else {
    setStorage(undefined);
  }
});

test("sin localStorage (SSR) lee vacío y no escribe", () => {
  assert.deepEqual(readStoredCart().lines, []);
  assert.equal(writeStoredCart(emptyCart()), false);
});

test("escribe y relee el mismo estado", () => {
  setStorage(memoryStorage());
  const state = addLine(emptyCart(), {
    variantId: "variant-1",
    quantity: 2,
    inputData: { email: "a@b.com" },
    display: {
      productId: null,
      productTitle: "Gift",
      variantName: "$25",
      imageUrl: "/x.svg",
      unitPriceAmount: "25.00",
    },
  });
  assert.equal(writeStoredCart(state), true);
  assert.deepEqual(readStoredCart().lines, state.lines);
});

test("JSON roto en storage → carrito vacío, sin excepción", () => {
  setStorage(memoryStorage({ [CART_STORAGE_KEY]: "no-es-json" }));
  assert.deepEqual(readStoredCart().lines, []);
});

test("storage que lanza en getItem/setItem no rompe (cuota/bloqueo)", () => {
  setStorage({
    getItem: () => {
      throw new Error("SecurityError");
    },
    setItem: () => {
      throw new Error("QuotaExceededError");
    },
    removeItem: () => {},
  });
  assert.deepEqual(readStoredCart().lines, []);
  assert.equal(writeStoredCart(emptyCart()), false);
});

test("subscribeStoredCart devuelve un unsubscribe seguro sin eventos disponibles", () => {
  const unsubscribe = subscribeStoredCart(() => {});
  assert.equal(typeof unsubscribe, "function");
  unsubscribe();
});

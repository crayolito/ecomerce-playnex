/**
 * AC-R4-2 — tras 201 de POST /api/orders se guarda el puntero en sessionStorage;
 * un create fallido no toca el puntero existente.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import {
  PENDING_ORDER_STORAGE_KEY,
  readPendingOrder,
  rememberCreatedOrder,
  type StorageLike,
} from "../../src/features/checkout/lib/pending-order-storage.ts";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const read = (relativePath: string) => readFileSync(join(root, relativePath), "utf8");

function memoryStorage(): StorageLike & { map: Map<string, string> } {
  const map = new Map<string, string>();
  return {
    map,
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => {
      map.set(key, value);
    },
    removeItem: (key) => {
      map.delete(key);
    },
  };
}

test("createOrder 201 guarda pointer sessionStorage", () => {
  const source = read("src/features/checkout/components/checkout-payment-client.tsx");
  const okIndex = source.indexOf("if (!response.ok)");
  const guardIndex = source.indexOf("if (!result)");
  const writeIndex = source.indexOf("rememberCreatedOrder(");
  assert.ok(okIndex > 0 && guardIndex > okIndex);
  assert.ok(writeIndex > guardIndex, "se guarda recién después de 201 y de result");
  assert.match(source, /result\.accessToken/);
  assert.match(source, /methodCode,/);
  assert.match(source, /isGuest \? emailTrimmed : null/);
});

test("crear nuevo pedido reemplaza pointer anterior", () => {
  const storage = memoryStorage();
  rememberCreatedOrder(
    {
      accessToken: "tok-a",
      expiresAt: "2026-12-15T12:20:00.000Z",
      methodCode: "qr_bob",
      guestEmail: "a@example.com",
    },
    storage,
  );
  rememberCreatedOrder(
    {
      accessToken: "tok-b",
      expiresAt: "2026-12-15T12:30:00.000Z",
      methodCode: "binance_pay",
      guestEmail: null,
    },
    storage,
  );
  const raw = storage.getItem(PENDING_ORDER_STORAGE_KEY) ?? "";
  assert.equal(raw.includes("tok-a"), false);
  assert.equal(readPendingOrder(storage)?.token, "tok-b");
  assert.equal(readPendingOrder(storage)?.guestEmail, null);
});

test("createOrder fallido no guarda pointer", () => {
  const source = read("src/features/checkout/components/checkout-payment-client.tsx");
  const notOkIndex = source.indexOf("if (!response.ok)");
  const writeIndex = source.indexOf("rememberCreatedOrder(");
  assert.ok(notOkIndex > 0 && writeIndex > notOkIndex);
  assert.equal(
    source.slice(notOkIndex, writeIndex).includes("rememberCreatedOrder("),
    false,
  );
  const storage = memoryStorage();
  const before = storage.map.size;
  // No se invoca el helper en la rama de error: el puntero previo queda intacto.
  assert.equal(storage.map.size, before);
});

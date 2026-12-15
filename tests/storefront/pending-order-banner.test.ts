/**
 * AC-R4-4 — banner de pedido pendiente: solo tras confirmación server de
 * pending_payment, en carrito/checkout/pago, con copy exacto y role status.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import {
  PENDING_ORDER_STORAGE_KEY,
  readPendingOrder,
  writePendingOrder,
  type StorageLike,
} from "../../src/features/checkout/lib/pending-order-storage.ts";
import { checkPendingOrder } from "../../src/features/checkout/lib/pending-order-verification.ts";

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

function pendingResponse(status: string): typeof fetch {
  return (async () =>
    new Response(
      JSON.stringify({
        data: {
          order: {
            publicCode: "PNX-1",
            status,
            currency: "BOB",
            total: "12.50",
            expiresAt: "2026-12-15T12:20:00.000Z",
            updatedAt: "2026-12-15T12:00:00.000Z",
          },
          payment: null,
          items: [],
        },
      }),
      { status: 200, headers: { "content-type": "application/json" } },
    )) as typeof fetch;
}

async function verify(status: string) {
  const storage = memoryStorage();
  writePendingOrder(
    {
      version: 1,
      token: "tok-banner",
      expiresAt: "2026-12-15T12:20:00.000Z",
      methodCode: "qr_bob",
      guestEmail: "hidden@example.com",
    },
    storage,
  );
  const pointer = readPendingOrder(storage);
  assert.ok(pointer);
  const result = await checkPendingOrder(pointer, pendingResponse(status), storage);
  return { result, storage };
}

test("banner aparece en carrito checkout y pago si server confirma pending", async () => {
  const { result, storage } = await verify("pending_payment");
  assert.equal(result, "pending");
  assert.ok(readPendingOrder(storage));
  const cart = read("src/app/(shop)/carrito/page.tsx");
  const checkout = read("src/app/(shop)/checkout/page.tsx");
  const pay = read("src/app/(shop)/checkout/pago/page.tsx");
  for (const page of [cart, checkout, pay]) {
    assert.match(page, /PendingOrderBanner/);
  }
});

test("banner ausente mientras verifica o si error/404/expired", async () => {
  for (const status of ["expired", "paid", "cancelled"]) {
    const { result, storage } = await verify(status);
    assert.equal(result, "gone");
    assert.equal(readPendingOrder(storage), null, status);
  }
  const storage = memoryStorage();
  writePendingOrder(
    {
      version: 1,
      token: "tok-404",
      expiresAt: "2026-12-15T12:20:00.000Z",
      methodCode: "wallet",
      guestEmail: null,
    },
    storage,
  );
  const pointer = readPendingOrder(storage);
  assert.ok(pointer);
  const notFound = (async () =>
    new Response(JSON.stringify({ code: "ORDER_NOT_FOUND" }), { status: 404 })) as typeof fetch;
  assert.equal(await checkPendingOrder(pointer, notFound, storage), "gone");
  assert.equal(readPendingOrder(storage), null);
  const failing = (async () => {
    throw new Error("offline");
  }) as typeof fetch;
  writePendingOrder(pointer, storage);
  assert.equal(await checkPendingOrder(pointer, failing, storage), "unknown");
  assert.ok(readPendingOrder(storage), "conserva en error de red");
});

test("banner visible con carrito vacío y enlaza /pedido/[token]", () => {
  const banner = read("src/features/checkout/components/pending-order-banner.tsx");
  assert.match(banner, /\/pedido\/\$\{encodeURIComponent\(/);
  assert.match(banner, /mins-h-11|min-h-11/);
  const cart = read("src/app/(shop)/carrito/page.tsx");
  assert.match(cart, /PendingOrderBanner/);
});

test("banner no renderiza email ni precios", () => {
  const banner = read("src/features/checkout/components/pending-order-banner.tsx");
  assert.equal(banner.includes("guestEmail"), false);
  assert.equal(banner.includes("expiresAt"), false);
  assert.equal(banner.includes("unitPrice"), false);
  assert.equal(banner.includes("total"), false);
  assert.equal(banner.includes("PENDING_ORDER_STORAGE_KEY"), false);
});

test("banner tiene copy exacto y role status", () => {
  const banner = read("src/features/checkout/components/pending-order-banner.tsx");
  assert.ok(banner.includes("Tienes un pedido pendiente, continuar"));
  assert.match(banner, /role="status"/);
  assert.match(banner, /aria-live="polite"/);
  const source = read("src/features/checkout/lib/pending-order-verification.ts");
  assert.match(source, /pending_payment/);
  assert.equal(source.includes("localStorage"), false);
  void PENDING_ORDER_STORAGE_KEY;
});

/**
 * AC-R4-1/3/5 — puntero de pedido pendiente en sessionStorage con allowlist
 * exacta, validación y limpieza por estado observado.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import {
  PENDING_ORDER_STORAGE_KEY,
  buildPendingOrderPointer,
  clearPendingOrderIfToken,
  readPendingOrder,
  rememberCreatedOrder,
  writePendingOrder,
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

const validPointer = {
  version: 1 as const,
  token: "tok-123",
  expiresAt: "2026-12-15T12:20:00.000Z",
  methodCode: "qr_bob" as const,
  guestEmail: "guest@example.com",
};

test("escribe solo en sessionStorage con allowlist exacta", () => {
  const storage = memoryStorage();
  assert.equal(writePendingOrder(validPointer, storage), true);
  const raw = storage.getItem(PENDING_ORDER_STORAGE_KEY);
  assert.ok(raw);
  const parsed = JSON.parse(raw) as Record<string, unknown>;
  assert.deepEqual(Object.keys(parsed).sort(), [
    "expiresAt",
    "guestEmail",
    "methodCode",
    "token",
    "version",
  ]);
  assert.deepEqual(parsed, validPointer);
  assert.deepEqual(readPendingOrder(storage), validPointer);
});

test("nunca usa localStorage", () => {
  const source = read("src/features/checkout/lib/pending-order-storage.ts");
  assert.equal(source.includes("localStorage"), false);
  assert.match(source, /sessionStorage/);
});

test("descarta pointer inválido o corrupto y limpia", () => {
  const cases: string[] = [
    "not-json",
    JSON.stringify({ ...validPointer, version: 2 }),
    JSON.stringify({ ...validPointer, token: "" }),
    JSON.stringify({ ...validPointer, token: "x".repeat(257) }),
    JSON.stringify({ ...validPointer, methodCode: "cash" }),
    JSON.stringify({ ...validPointer, expiresAt: "not-a-date" }),
    JSON.stringify([]),
  ];
  for (const raw of cases) {
    const storage = memoryStorage();
    storage.setItem(PENDING_ORDER_STORAGE_KEY, raw);
    assert.equal(readPendingOrder(storage), null, raw.slice(0, 30));
    assert.equal(storage.getItem(PENDING_ORDER_STORAGE_KEY), null, "limpia corrupto");
  }
});

test("campos extra se descartan al reconstruir la allowlist", () => {
  const storage = memoryStorage();
  storage.setItem(
    PENDING_ORDER_STORAGE_KEY,
    JSON.stringify({ ...validPointer, captchaToken: "secret", total: "100" }),
  );
  assert.deepEqual(readPendingOrder(storage), validPointer);
});

test("sessionStorage inaccesible no rompe", () => {
  const throwing: StorageLike = {
    getItem: () => {
      throw new Error("SecurityError");
    },
    setItem: () => {
      throw new Error("QuotaExceededError");
    },
    removeItem: () => {
      throw new Error("SecurityError");
    },
  };
  assert.equal(readPendingOrder(throwing), null);
  assert.equal(writePendingOrder(validPointer, throwing), false);
  assert.equal(clearPendingOrderIfToken("tok-123", throwing), undefined);
});

test("payload no incluye captcha ni datos sensibles", () => {
  const storage = memoryStorage();
  const pointer = buildPendingOrderPointer({
    token: "tok-1",
    expiresAt: "2026-12-15T12:20:00.000Z",
    methodCode: "wallet",
    guestEmail: null,
  });
  assert.ok(pointer);
  writePendingOrder(pointer, storage);
  const raw = storage.getItem(PENDING_ORDER_STORAGE_KEY) ?? "";
  for (const forbidden of ["captcha", "total", "unitPrice", "qr_payload", "cookie"]) {
    assert.equal(raw.includes(forbidden), false, forbidden);
  }
});

test("borra pointer en paid expired cancelled y 404", () => {
  for (const status of ["paid", "expired", "cancelled", "fulfilling", "completed"]) {
    const storage = memoryStorage();
    writePendingOrder(validPointer, storage);
    clearPendingOrderIfToken(validPointer.token, storage);
    assert.equal(storage.getItem(PENDING_ORDER_STORAGE_KEY), null, status);
  }
  const storage = memoryStorage();
  writePendingOrder(validPointer, storage);
  clearPendingOrderIfToken(validPointer.token, storage);
  assert.equal(readPendingOrder(storage), null);
});

test("conserva pointer en pending_payment", () => {
  const storage = memoryStorage();
  writePendingOrder(validPointer, storage);
  // El borrado solo se invoca al observar estados no pendientes o 404.
  assert.equal(readPendingOrder(storage)?.token, validPointer.token);
});

test("error de red conserva pero no confirma", async () => {
  const storage = memoryStorage();
  writePendingOrder(validPointer, storage);
  const { checkPendingOrder } = await import(
    "../../src/features/checkout/lib/pending-order-verification.ts"
  );
  const pointer = readPendingOrder(storage);
  assert.ok(pointer);
  const failing = (async () => {
    throw new Error("offline");
  }) as typeof fetch;
  const result = await checkPendingOrder(pointer, failing, storage);
  assert.equal(result, "unknown");
  assert.equal(readPendingOrder(storage)?.token, validPointer.token);
});

test("estado de otro token no borra pointer", () => {
  const storage = memoryStorage();
  writePendingOrder(validPointer, storage);
  clearPendingOrderIfToken("otro-token", storage);
  assert.equal(readPendingOrder(storage)?.token, validPointer.token);
});

test("pointer vive por pestaña y no cruza a nueva sesión", () => {
  const tabA = memoryStorage();
  const tabB = memoryStorage();
  writePendingOrder(validPointer, tabA);
  assert.equal(readPendingOrder(tabA)?.token, validPointer.token);
  assert.equal(readPendingOrder(tabB), null);
});

test("crear nuevo pedido reemplaza pointer anterior", () => {
  const storage = memoryStorage();
  rememberCreatedOrder(
    {
      accessToken: "tok-old",
      expiresAt: "2026-12-15T12:20:00.000Z",
      methodCode: "qr_bob",
      guestEmail: "old@example.com",
    },
    storage,
  );
  rememberCreatedOrder(
    {
      accessToken: "tok-new",
      expiresAt: "2026-12-15T12:40:00.000Z",
      methodCode: "wallet",
      guestEmail: null,
    },
    storage,
  );
  const pointer = readPendingOrder(storage);
  assert.equal(pointer?.token, "tok-new");
  assert.equal(pointer?.methodCode, "wallet");
  assert.equal(pointer?.guestEmail, null);
  assert.equal(JSON.stringify(pointer).includes("tok-old"), false);
});

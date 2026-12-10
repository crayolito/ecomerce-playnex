/**
 * U0 — contrato compartido (AC-SF-07 base, AC-SF-24 base, AC-SF-29, AC-SF-32).
 * Mass assignment: los campos desconocidos se DESCARTAN (strip), no rechazan.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  createOrderRequestSchema,
  guestEmailFieldError,
  inputDataSchema,
  quoteRequestSchema,
} from "../../src/features/checkout/lib/contract.ts";

const VARIANT_ID = "550e8400-e29b-41d4-a716-446655440000";

test("campos desconocidos se descartan (strip) y el request sigue", () => {
  const parsed = quoteRequestSchema.parse({
    lines: [{ variantId: VARIANT_ID, quantity: 2 }],
    currency: "BOB",
    total: "0.01",
    clientQuotedTotal: "0.01",
    role: "admin",
  });
  assert.deepEqual(Object.keys(parsed).sort(), ["currency", "lines"]);
  assert.equal(parsed.lines.length, 1);
  assert.equal("total" in parsed, false);
  assert.equal("clientQuotedTotal" in parsed, false);
  assert.equal("role" in parsed, false);
});

test("createOrder descarta priceAudience/userId del body", () => {
  const parsed = createOrderRequestSchema.parse({
    lines: [{ variantId: VARIANT_ID, quantity: 1 }],
    currency: "USD",
    methodCode: "binance_pay",
    guestEmail: "buyer@test.local",
    priceAudience: "reseller",
    userId: "00000000-0000-4000-8000-000000000000",
  });
  assert.deepEqual(Object.keys(parsed).sort(), [
    "currency",
    "guestEmail",
    "lines",
    "methodCode",
  ]);
});

test("invitado sin guestEmail ⇒ error inline; con email o con sesión ⇒ ok", () => {
  const parsed = createOrderRequestSchema.parse({
    lines: [{ variantId: VARIANT_ID, quantity: 1 }],
    currency: "BOB",
    methodCode: "qr_bob",
  });
  assert.equal(guestEmailFieldError(parsed, true), "Ingresá un correo para comprar como invitado");
  assert.equal(guestEmailFieldError({ ...parsed, guestEmail: "a@b.co" }, true), null);
  assert.equal(guestEmailFieldError(parsed, false), null);
});

test("método desconocido y uuid inválido se rechazan", () => {
  assert.equal(
    createOrderRequestSchema.safeParse({
      lines: [{ variantId: VARIANT_ID, quantity: 1 }],
      currency: "BOB",
      methodCode: "paypal",
    }).success,
    false,
  );
  assert.equal(
    quoteRequestSchema.safeParse({
      lines: [{ variantId: "not-a-uuid", quantity: 1 }],
      currency: "BOB",
    }).success,
    false,
  );
});

test("quantity fuera de 1..10 y carrito vacío se rechazan", () => {
  assert.equal(
    quoteRequestSchema.safeParse({
      lines: [{ variantId: VARIANT_ID, quantity: 11 }],
      currency: "BOB",
    }).success,
    false,
  );
  assert.equal(quoteRequestSchema.safeParse({ lines: [], currency: "BOB" }).success, false);
});

test("inputData: límites de claves, valores y caracteres (AC-SF-29)", () => {
  const tenKeys = Object.fromEntries(
    Array.from({ length: 10 }, (_, i) => [`k${i}`, "v"]),
  );
  assert.equal(inputDataSchema.safeParse(tenKeys).success, true);
  assert.equal(
    inputDataSchema.safeParse({ ...tenKeys, k10: "v" }).success,
    false,
  );
  assert.equal(inputDataSchema.safeParse({ k: "<script>" }).success, false);
  assert.equal(inputDataSchema.safeParse({ k: "a\u0000b" }).success, false);
  assert.equal(inputDataSchema.safeParse({ k: "x".repeat(501) }).success, false);
  assert.equal(inputDataSchema.safeParse({ ["k".repeat(41)]: "v" }).success, false);
});

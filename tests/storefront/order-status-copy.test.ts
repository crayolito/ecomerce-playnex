/**
 * U6/T19 — copy de estados del pedido (AC-SF-16): los 6 estados del CHECK y fallback.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import {
  ORDER_STATUSES,
  UNKNOWN_ORDER_STATUS_COPY,
  isOrderStatus,
  orderStatusCopy,
} from "../../src/features/order-confirmation/lib/order-status-copy.ts";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");

test("los 6 estados del CHECK tienen copy propio y no vacío", () => {
  assert.deepEqual([...ORDER_STATUSES], [
    "pending_payment",
    "paid",
    "fulfilling",
    "completed",
    "expired",
    "cancelled",
  ]);

  const seen = new Set<string>();
  for (const status of ORDER_STATUSES) {
    const copy = orderStatusCopy(status);
    assert.ok(copy.title.length > 0, `${status} sin título`);
    assert.ok(copy.description.length > 0, `${status} sin descripción`);
    assert.ok(!seen.has(copy.title), `copy duplicado para ${status}`);
    seen.add(copy.title);
  }
});

test("cada estado tiene su tono visual", () => {
  assert.equal(orderStatusCopy("paid").tone, "success");
  assert.equal(orderStatusCopy("completed").tone, "success");
  assert.equal(orderStatusCopy("pending_payment").tone, "warning");
  assert.equal(orderStatusCopy("fulfilling").tone, "warning");
  assert.equal(orderStatusCopy("expired").tone, "danger");
  assert.equal(orderStatusCopy("cancelled").tone, "danger");
});

test("sin promesa de detección automática del pago (QR manual)", () => {
  const copy = orderStatusCopy("pending_payment");
  assert.match(copy.description, /administrador/);
  assert.equal(/detect(aremos|amos)/i.test(copy.description), false);
});

test("copy expired no promete reintentar pago", () => {
  const copy = orderStatusCopy("expired");
  assert.equal(/reintentar/i.test(copy.description), false);
  assert.match(copy.description, /volver a comprar/i);
});

test("estado desconocido cae al fallback explícito", () => {
  assert.equal(isOrderStatus("refunded"), false);
  assert.deepEqual(orderStatusCopy("refunded"), UNKNOWN_ORDER_STATUS_COPY);
  assert.deepEqual(orderStatusCopy(""), UNKNOWN_ORDER_STATUS_COPY);
  assert.equal(UNKNOWN_ORDER_STATUS_COPY.tone, "neutral");
});

test("S8 ajustes-dic21: vista de entrega del invitado muestra En revisión y Reembolsado sin internos", () => {
  const source = readFileSync(
    join(root, "src/features/entrega/components/order-delivery-section.tsx"),
    "utf8",
  );
  assert.match(source, /failed: "En revisión"/);
  assert.match(source, /"Reembolsado"/);
  assert.match(source, /Estamos revisando tu producto/);
  assert.equal(source.includes("No disponible"), false);
  assert.equal(source.includes("No pudimos completar esta entrega"), false);
  assert.equal(/failureReason|failure_reason\s*:/.test(source), false);
});

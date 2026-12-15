/**
 * AC-R2-1 — estado efectivo compartido: pending_payment con expires_at <= now
 * se lee como expired sin escribir en DB (reloj determinista inyectado).
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { computeEffectiveOrderStatus } from "../../src/features/checkout/lib/order-effective-status.ts";

const now = new Date("2026-12-15T12:00:00.000Z");

test("pending_payment con expires_at == now es expired", () => {
  assert.equal(
    computeEffectiveOrderStatus({ status: "pending_payment", expiresAt: now.toISOString() }, now),
    "expired",
  );
});

test("pending_payment con expires_at anterior (<) es expired", () => {
  assert.equal(
    computeEffectiveOrderStatus(
      { status: "pending_payment", expiresAt: "2026-12-15T11:59:59.000Z" },
      now,
    ),
    "expired",
  );
});

test("expires_at futuro sigue pending_payment", () => {
  assert.equal(
    computeEffectiveOrderStatus(
      { status: "pending_payment", expiresAt: "2026-12-15T12:00:01.000Z" },
      now,
    ),
    "pending_payment",
  );
});

test("estado distinto de pending_payment no se altera", () => {
  for (const status of ["paid", "fulfilling", "completed", "expired", "cancelled"]) {
    assert.equal(
      computeEffectiveOrderStatus({ status, expiresAt: "2026-12-15T11:00:00.000Z" }, now),
      status,
    );
  }
});

test("expires_at null no se considera vencido", () => {
  assert.equal(
    computeEffectiveOrderStatus({ status: "pending_payment", expiresAt: null }, now),
    "pending_payment",
  );
});

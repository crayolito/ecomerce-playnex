import assert from "node:assert/strict";
import { test } from "node:test";
import {
  classifyOrderForConfirmation,
  type LateConfirmationReason,
} from "../../src/features/payments/lib/late-payment-policy.ts";

const NOW = new Date("2026-12-15T12:00:00.000Z");
const before = new Date(NOW.getTime() - 1);
const after = new Date(NOW.getTime() + 1);

test("pagable iff pending_payment y (expires_at null o > now); resto late", () => {
  assert.deepEqual(
    classifyOrderForConfirmation({ status: "pending_payment", expiresAt: after, now: NOW }),
    { payable: true },
  );
  for (const status of ["expired", "cancelled", "paid", "fulfilling", "completed"]) {
    const out = classifyOrderForConfirmation({ status, expiresAt: after, now: NOW });
    assert.equal(out.payable, false);
  }
});

test("pending_payment con expires_at == now → effective_expired", () => {
  assert.deepEqual(
    classifyOrderForConfirmation({ status: "pending_payment", expiresAt: NOW, now: NOW }),
    { payable: false, reason: "effective_expired" },
  );
  assert.deepEqual(
    classifyOrderForConfirmation({
      status: "pending_payment",
      expiresAt: before,
      now: NOW,
    }),
    { payable: false, reason: "effective_expired" },
  );
});

test("expires_at null con pending_payment → pagable", () => {
  assert.deepEqual(
    classifyOrderForConfirmation({ status: "pending_payment", expiresAt: null, now: NOW }),
    { payable: true },
  );
  assert.deepEqual(
    classifyOrderForConfirmation({ status: "expired", expiresAt: null, now: NOW }),
    { payable: false, reason: "order_expired" },
  );
});

test("expired/cancelled/paid/fulfilling/completed → razón correspondiente", () => {
  const cases: Array<[string, LateConfirmationReason]> = [
    ["expired", "order_expired"],
    ["cancelled", "order_cancelled"],
    ["paid", "order_not_payable"],
    ["fulfilling", "order_not_payable"],
    ["completed", "order_not_payable"],
  ];
  for (const [status, reason] of cases) {
    assert.deepEqual(
      classifyOrderForConfirmation({ status, expiresAt: null, now: NOW }),
      { payable: false, reason },
      status,
    );
  }
});

test("property: clasificación pagable ⇔ pending_payment && (expires_at null || expires_at > now)", () => {
  let seed = 0x9e3779b9;
  const next = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed;
  };
  const statuses = [
    "pending_payment",
    "expired",
    "cancelled",
    "paid",
    "fulfilling",
    "completed",
    "unknown",
  ];
  const reasons = new Set<LateConfirmationReason>([
    "effective_expired",
    "order_expired",
    "order_cancelled",
    "order_not_payable",
  ]);
  const base = NOW.getTime();
  for (let i = 0; i < 240; i += 1) {
    const status = statuses[next() % statuses.length];
    const expiresAt =
      next() % 4 === 0
        ? null
        : new Date(base + ((next() % 9) - 4) * 1000);
    const now = new Date(base + ((next() % 3) - 1) * 0);
    const out = classifyOrderForConfirmation({ status, expiresAt, now });
    const expectedPayable =
      status === "pending_payment" &&
      (expiresAt === null || expiresAt.getTime() > now.getTime());
    assert.equal(out.payable, expectedPayable, `case ${i}: ${status}`);
    if (!out.payable) assert.ok(reasons.has(out.reason));
    assert.deepEqual(
      classifyOrderForConfirmation({ status, expiresAt, now }),
      out,
      "mismo now produce mismo resultado",
    );
  }
});

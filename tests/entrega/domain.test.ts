/**
 * U2/U7/U8 — dominio puro de Entrega: máquina de estados, ruteo, allowlist de
 * reintento, envelope/aplanado y política de acceso. Sin BD.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { randomBytes } from "node:crypto";
import { planItem } from "../../src/features/entrega/domain/delivery-plan.ts";
import { nextOrderState } from "../../src/features/entrega/domain/order-state.ts";
import {
  buildStockEnvelope,
  flattenForView,
  normalizeManualFields,
} from "../../src/features/entrega/domain/content-envelope.ts";
import {
  RETRYABLE_FAILURE_REASONS,
  isRetryableFailureReason,
} from "../../src/features/entrega/domain/retry-policy.ts";
import {
  canAccessConversation,
  canRevealOrderContent,
} from "../../src/features/entrega/domain/access-policy.ts";
import { hashOpaqueToken, generateOpaqueToken } from "../../src/lib/tokens/opaque-token.ts";

const items = (...statuses: Array<"pending" | "delivered" | "failed" | "cancelled">) =>
  statuses.map((status) => ({ status }));

test("order-state: failed ⇒ fulfilling + atención; terminales ⇒ completed", () => {
  assert.deepEqual(nextOrderState("paid", items("delivered")), {
    kind: "transition",
    status: "completed",
    setCompletedAt: true,
    raiseAttention: false,
  });
  assert.deepEqual(nextOrderState("fulfilling", items("delivered", "failed")), {
    kind: "transition",
    status: "fulfilling",
    setCompletedAt: false,
    raiseAttention: true,
  });
  assert.deepEqual(nextOrderState("fulfilling", items("delivered", "pending")), {
    kind: "transition",
    status: "fulfilling",
    setCompletedAt: false,
    raiseAttention: false,
  });
  // S9: ítems reembolsados/cancelados cuentan como resueltos; si todos son
  // terminales el pedido cierra como completed (también solo de proveedor).
  assert.deepEqual(nextOrderState("fulfilling", items("cancelled")), {
    kind: "transition",
    status: "completed",
    setCompletedAt: true,
    raiseAttention: false,
  });
  assert.deepEqual(nextOrderState("paid", items("delivered", "cancelled")), {
    kind: "transition",
    status: "completed",
    setCompletedAt: true,
    raiseAttention: false,
  });
  assert.deepEqual(nextOrderState("fulfilling", items("cancelled", "failed")), {
    kind: "transition",
    status: "fulfilling",
    setCompletedAt: false,
    raiseAttention: true,
  });
  assert.deepEqual(nextOrderState("completed", items("delivered")), { kind: "noop" });
});

test("delivery-plan: rutea por tipo y falla tipado sin datos del proveedor", () => {
  const base = {
    fulfillmentStatus: "pending" as const,
    providerVariantId: null,
    externalPriceId: null,
  };
  assert.equal(planItem({ ...base, fulfillmentType: "own_stock" }).kind, "own_stock");
  assert.equal(planItem({ ...base, fulfillmentType: "manual_chat" }).kind, "manual");
  assert.deepEqual(planItem({ ...base, fulfillmentType: "provider_code" }), {
    kind: "fail",
    code: "PROVIDER_VARIANT_MISSING",
  });
  assert.deepEqual(
    planItem({
      ...base,
      fulfillmentStatus: "delivered",
      fulfillmentType: "own_stock",
    }),
    { kind: "skip", reason: "terminal" },
  );
});

test("delivery-plan: manual_chat (cuentas/códigos) espera entrega manual; own_stock legado sigue automático", () => {
  const base = {
    fulfillmentStatus: "pending" as const,
    providerVariantId: null,
    externalPriceId: null,
  };
  assert.equal(planItem({ ...base, fulfillmentType: "manual_chat" }).kind, "manual");
  assert.equal(planItem({ ...base, fulfillmentType: "own_stock" }).kind, "own_stock");
});

test("retry-policy: allowlist cerrada; permanentes nunca reintentan", () => {
  for (const reason of [
    "OWN_STOCK_UNIT_COUNT_MISMATCH",
    "OWN_STOCK_PAYLOAD_INVALID",
    "PROVIDER_PORT_UNAVAILABLE",
    "PROVIDER_FULFILLMENT_FAILED",
  ]) {
    assert.equal(isRetryableFailureReason(reason), true, reason);
  }
  for (const reason of [
    "UNKNOWN_FULFILLMENT_TYPE",
    "PROVIDER_VARIANT_MISSING",
    null,
    "",
  ]) {
    assert.equal(isRetryableFailureReason(reason), false, String(reason));
  }
  assert.equal(RETRYABLE_FAILURE_REASONS.size, 4);
});

test("content-envelope: aplana D2 y trunca límites de vista sin mutar el blob", () => {
  const unit = {
    v: 1,
    fields: Array.from({ length: 25 }, (_, i) => ({
      label: `Campo ${i}`,
      value: "x".repeat(2500),
    })),
  };
  const envelope = buildStockEnvelope([unit]);
  const rows = flattenForView(envelope);
  assert.equal(rows.length, 20);
  assert.equal(rows[0].label, "Campo 0");
  assert.equal(rows[0].value.length, 2000);
  assert.ok(!JSON.stringify(rows).includes('"v":1'));

  assert.deepEqual(flattenForView({ v: 1, kind: "provider", result: { a: 1 } }), [
    { label: "a", value: "1" },
  ]);
  assert.equal(flattenForView({ v: 1, kind: "stock", units: [] }).length, 0);
});

test("normalizeManualFields: 1..20 campos, no vacíos, value ≤ 2000", () => {
  assert.equal(normalizeManualFields([]), null);
  assert.equal(normalizeManualFields([{ label: "", value: "x" }]), null);
  assert.equal(normalizeManualFields([{ label: "a", value: "x".repeat(2001) }]), null);
  assert.deepEqual(normalizeManualFields([{ label: " Usuario ", value: " foo " }]), [
    { label: "Usuario", value: "foo" },
  ]);
  assert.equal(
    normalizeManualFields(
      Array.from({ length: 21 }, (_, i) => ({ label: `c${i}`, value: "v" })),
    ),
    null,
  );
});

test("access-policy: dueño y token revelan; admin no; public_code nunca", () => {
  const { plaintext, hash } = generateOpaqueToken();
  const resource = { userId: "u1", accessTokenHash: hash };

  assert.equal(
    canRevealOrderContent(resource, { kind: "user", userId: "u1", role: "customer" }),
    true,
  );
  assert.equal(
    canRevealOrderContent(resource, { kind: "user", userId: "u2", role: "customer" }),
    false,
  );
  assert.equal(
    canRevealOrderContent(resource, { kind: "user", userId: "u1", role: "admin" }),
    false,
  );
  assert.equal(canRevealOrderContent(resource, { kind: "guest", token: plaintext }), true);
  assert.equal(canRevealOrderContent(resource, { kind: "guest", token: "nope" }), false);
  assert.equal(canRevealOrderContent(resource, { kind: "guest", token: null }), false);
  assert.equal(
    canRevealOrderContent(resource, { kind: "none" }),
    false,
  );
  assert.equal(
    canAccessConversation(resource, { kind: "user", userId: "x", role: "admin" }),
    true,
  );
});

test("access-policy: hash inválido y recurso sin token no autorizan", () => {
  const token = generateOpaqueToken();
  assert.equal(
    canRevealOrderContent(
      { userId: null, accessTokenHash: randomBytes(4) },
      { kind: "guest", token: token.plaintext },
    ),
    false,
  );
  assert.equal(
    canRevealOrderContent(
      { userId: null, accessTokenHash: hashOpaqueToken(token.plaintext) },
      { kind: "guest", token: token.plaintext },
    ),
    true,
  );
  assert.equal(
    canRevealOrderContent(
      { userId: null, accessTokenHash: null },
      { kind: "guest", token: token.plaintext },
    ),
    false,
  );
});

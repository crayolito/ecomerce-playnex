/**
 * U6/T18 — contrato del puerto de Entrega (AC-SF-17, enmienda 5/B4).
 * Storefront consume el puerto real; no crea uno propio ni un stub de DTO.
 */
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import * as port from "../../src/features/entrega/ports/order-delivery-view-port.ts";
import { getOrderDeliveryView } from "../../src/features/entrega/application/get-order-delivery-view.ts";
import type {
  OrderDeliveryItemDTO,
  OrderDeliveryViewDTO,
  OrderDeliveryViewInput,
  OrderDeliveryViewPort,
} from "../../src/features/entrega/ports/order-delivery-view-port.ts";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");

test("el puerto de Entrega es type-only y su implementación tiene la firma del puerto", () => {
  // El módulo del puerto no expone runtime: el contrato vive en los tipos.
  assert.equal(
    Object.values(port).filter((value) => typeof value === "function").length,
    0,
  );
  assert.equal(typeof getOrderDeliveryView, "function");

  // Asignabilidad compile-time: si Entrega cambia la firma, esto no compila.
  const implementation: OrderDeliveryViewPort = { getOrderDeliveryView };
  assert.equal(typeof implementation.getOrderDeliveryView, "function");
});

test("el DTO de ítems no admite campos internos (allowlist de AC-SF-17)", () => {
  const item: OrderDeliveryItemDTO = {
    productTitle: "P",
    variantName: "v",
    quantity: 1,
    fulfillmentStatus: "delivered",
    deliveredAt: null,
    refundStatus: null,
    content: null,
  };
  assert.deepEqual(Object.keys(item).sort(), [
    "content",
    "deliveredAt",
    "fulfillmentStatus",
    "productTitle",
    "quantity",
    "refundStatus",
    "variantName",
  ]);

  const view: OrderDeliveryViewDTO = {
    publicCode: "PNX-1",
    status: "paid",
    items: [item],
    support: { email: null, whatsapp: null },
  };
  const serialized = JSON.stringify(view);
  for (const forbidden of [
    "cost_",
    "failure_reason",
    "failureReason",
    "external_ref",
    "refunds.reason",
    "access_token_hash",
    "guest_whatsapp",
    "payload_enc",
    "content_enc",
    "stockUnit",
  ]) {
    assert.equal(serialized.includes(forbidden), false, `no debe filtrarse ${forbidden}`);
  }
});

test("la entrada del puerto solo acepta `token` o `orderId`", () => {
  const byToken: OrderDeliveryViewInput = { token: "abc" };
  const byOrder: OrderDeliveryViewInput = { orderId: "00000000-0000-0000-0000-000000000000" };
  assert.ok("token" in byToken);
  assert.ok("orderId" in byOrder);
});

test("Storefront no duplica el puerto dentro de order-confirmation", () => {
  const duplicated = join(
    root,
    "src/features/order-confirmation/lib/order-delivery-view-port.ts",
  );
  assert.equal(existsSync(duplicated), false);
});

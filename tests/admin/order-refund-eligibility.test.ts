import assert from "node:assert/strict";
import { test } from "node:test";
import {
  canRefundItemFromModal,
  canRefundOrderToWallet,
  canRefundWholeOrderFromModal,
  isItemEligibleForWalletRefund,
} from "../../src/features/admin/lib/order-refund-eligibility.ts";

const baseOrder = {
  buyerType: "customer",
  orderStatus: "completed",
  hasConfirmedPayment: true,
};

test("S1: elegibilidad de ítem — entregado y fallo de proveedor sí; pendientes y fallo propio no", () => {
  assert.equal(
    isItemEligibleForWalletRefund({ fulfillmentStatus: "delivered", fulfillmentType: "manual_chat" }),
    true,
  );
  assert.equal(
    isItemEligibleForWalletRefund({ fulfillmentStatus: "delivered", fulfillmentType: "own_stock" }),
    true,
  );
  assert.equal(
    isItemEligibleForWalletRefund({ fulfillmentStatus: "failed", fulfillmentType: "provider_code" }),
    true,
  );
  assert.equal(
    isItemEligibleForWalletRefund({ fulfillmentStatus: "failed", fulfillmentType: "provider_topup" }),
    true,
  );
  assert.equal(
    isItemEligibleForWalletRefund({ fulfillmentStatus: "failed", fulfillmentType: "own_stock" }),
    false,
  );
  assert.equal(
    isItemEligibleForWalletRefund({ fulfillmentStatus: "awaiting_manual", fulfillmentType: "manual_chat" }),
    false,
  );
  assert.equal(
    isItemEligibleForWalletRefund({ fulfillmentStatus: "pending", fulfillmentType: "own_stock" }),
    false,
  );
  assert.equal(
    isItemEligibleForWalletRefund({ fulfillmentStatus: "cancelled", fulfillmentType: "provider_code" }),
    false,
  );
});

test("S1: reembolso a billetera solo con cliente registrado, estado permitido y pago confirmado", () => {
  assert.equal(canRefundOrderToWallet(baseOrder), true);
  assert.equal(canRefundOrderToWallet({ ...baseOrder, buyerType: "reseller" }), true);
  assert.equal(canRefundOrderToWallet({ ...baseOrder, orderStatus: "paid" }), true);
  assert.equal(canRefundOrderToWallet({ ...baseOrder, orderStatus: "fulfilling" }), true);

  assert.equal(canRefundOrderToWallet({ ...baseOrder, buyerType: "guest" }), false);
  assert.equal(canRefundOrderToWallet({ ...baseOrder, orderStatus: "pending_payment" }), false);
  assert.equal(canRefundOrderToWallet({ ...baseOrder, orderStatus: "expired" }), false);
  assert.equal(canRefundOrderToWallet({ ...baseOrder, orderStatus: "cancelled" }), false);
  assert.equal(canRefundOrderToWallet({ ...baseOrder, hasConfirmedPayment: false }), false);
});

test("S1: botón por producto — no duplica acción operativa ni reembolsa done/activos", () => {
  const delivered = {
    fulfillmentStatus: "delivered",
    fulfillmentType: "manual_chat",
    refundStatus: null,
  };
  assert.equal(
    canRefundItemFromModal({
      ...baseOrder,
      item: delivered,
      hasOperationalWalletRefundAction: false,
    }),
    true,
  );
  assert.equal(
    canRefundItemFromModal({
      ...baseOrder,
      item: { ...delivered, refundStatus: "rejected" },
      hasOperationalWalletRefundAction: false,
    }),
    true,
  );
  assert.equal(
    canRefundItemFromModal({
      ...baseOrder,
      item: { ...delivered, refundStatus: "requested" },
      hasOperationalWalletRefundAction: false,
    }),
    false,
  );
  assert.equal(
    canRefundItemFromModal({
      ...baseOrder,
      item: { ...delivered, refundStatus: "approved" },
      hasOperationalWalletRefundAction: false,
    }),
    false,
  );
  assert.equal(
    canRefundItemFromModal({
      ...baseOrder,
      item: { ...delivered, refundStatus: "done" },
      hasOperationalWalletRefundAction: false,
    }),
    false,
  );
  assert.equal(
    canRefundItemFromModal({
      ...baseOrder,
      item: delivered,
      hasOperationalWalletRefundAction: true,
    }),
    false,
  );
  assert.equal(
    canRefundItemFromModal({
      ...baseOrder,
      buyerType: "guest",
      item: delivered,
      hasOperationalWalletRefundAction: false,
    }),
    false,
  );
});

test("S1: pedido total — exige todos los ítems no reembolsados elegibles y sin reembolso activo", () => {
  const delivered = {
    fulfillmentStatus: "delivered",
    fulfillmentType: "manual_chat",
    refundStatus: null,
  };
  const failedProvider = {
    fulfillmentStatus: "failed",
    fulfillmentType: "provider_code",
    refundStatus: null,
  };
  assert.equal(
    canRefundWholeOrderFromModal({ ...baseOrder, items: [delivered, failedProvider] }),
    true,
  );
  assert.equal(
    canRefundWholeOrderFromModal({
      ...baseOrder,
      items: [
        delivered,
        { ...delivered, refundStatus: "done" },
      ],
    }),
    true,
  );
  assert.equal(
    canRefundWholeOrderFromModal({
      ...baseOrder,
      items: [{ ...delivered, refundStatus: "done" }],
    }),
    false,
  );
  assert.equal(
    canRefundWholeOrderFromModal({
      ...baseOrder,
      items: [
        delivered,
        { fulfillmentStatus: "awaiting_manual", fulfillmentType: "manual_chat", refundStatus: null },
      ],
    }),
    false,
  );
  assert.equal(
    canRefundWholeOrderFromModal({
      ...baseOrder,
      items: [delivered, { ...delivered, refundStatus: "requested" }],
    }),
    false,
  );
  assert.equal(
    canRefundWholeOrderFromModal({ ...baseOrder, buyerType: "guest", items: [delivered] }),
    false,
  );
});

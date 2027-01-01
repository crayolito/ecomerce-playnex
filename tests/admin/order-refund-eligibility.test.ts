import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { test } from "node:test";
import {
  canRefundItemFromModal,
  canRefundOrderToWallet,
  canRefundWholeOrderFromModal,
  isItemEligibleForWalletRefund,
} from "../../src/features/admin/lib/order-refund-eligibility.ts";
import type { RefundQueueRowDTO } from "../../src/features/admin/application/list-refund-queue.ts";
import { loadComponent, renderToHtml, React } from "../home-editable/render-helper.mjs";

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

test("S2: modales de reembolso usan «comprador» y nunca «cliente»", () => {
  const files = [
    "src/features/admin/components/admin-refund-decision-modal.tsx",
    "src/features/admin/components/admin-order-refund-modal.tsx",
  ];
  for (const file of files) {
    const source = readFileSync(resolve(process.cwd(), file), "utf8");
    assert.doesNotMatch(source, /\bcliente(s)?\b/i, `${file} conserva «cliente»`);
    assert.match(source, /comprador/i, `${file} no usa «comprador»`);
  }

  const { AdminRefundDecisionModal, AdminRefundFailedItemModal, REFUND_DECISION_COPY } =
    loadComponent("src/features/admin/components/admin-refund-decision-modal.tsx");
  const { AdminOrderRefundModal } = loadComponent(
    "src/features/admin/components/admin-order-refund-modal.tsx",
  );

  const row: RefundQueueRowDTO = {
    refundId: "r1",
    orderId: "o1",
    orderCode: "ORD-1",
    clientLabel: "Comprador",
    clientEmail: null,
    guestWhatsapp: null,
    amountBob: "69.60",
    amountUsd: "10.00",
    destination: "wallet",
    requestedAt: "2027-01-01T00:00:00.000Z",
    itemTitle: "Recarga",
    itemStatus: "failed",
    itemDelivered: false,
    clientRegistered: true,
  };
  for (const kind of ["wallet", "coordinate", "done", "reject"] as const) {
    const description: string = REFUND_DECISION_COPY[kind].description(row);
    assert.match(description, /comprador/);
    assert.doesNotMatch(description, /\bcliente(s)?\b/i);
  }

  const walletModal = renderToHtml(
    React.createElement(AdminRefundDecisionModal, {
      open: true,
      kind: "wallet",
      row,
      pending: false,
      error: null,
      onClose: () => {},
      onConfirm: () => {},
    }),
  );
  assert.match(walletModal, /comprador registrado/);
  assert.doesNotMatch(walletModal, /\bcliente(s)?\b/i);

  const failedModal = renderToHtml(
    React.createElement(AdminRefundFailedItemModal, {
      open: true,
      orderItemId: "item-1",
      orderCode: "ORD-1",
      productTitle: "Recarga",
      onClose: () => {},
      onRefunded: () => {},
    }),
  );
  assert.match(failedModal, /billetera del comprador/);
  assert.doesNotMatch(failedModal, /\bcliente(s)?\b/i);

  const orderModal = renderToHtml(
    React.createElement(AdminOrderRefundModal, {
      open: true,
      orderId: "o1",
      orderCode: "ORD-1",
      onClose: () => {},
      onRefunded: () => {},
    }),
  );
  assert.match(orderModal, /billetera del comprador/);
  assert.doesNotMatch(orderModal, /\bcliente(s)?\b/i);

  const itemModal = renderToHtml(
    React.createElement(AdminOrderRefundModal, {
      open: true,
      orderId: "o1",
      orderCode: "ORD-1",
      orderItemId: "item-1",
      productTitle: "Recarga",
      onClose: () => {},
      onRefunded: () => {},
    }),
  );
  assert.match(itemModal, /billetera del comprador/);
  assert.equal(itemModal.includes("no se puede deshacer"), true);
  assert.doesNotMatch(itemModal, /\bcliente(s)?\b/i);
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

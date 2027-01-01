export type WalletRefundableItem = {
  fulfillmentStatus: string;
  fulfillmentType: string;
  refundStatus: string | null;
};

/**
 * Ítem elegible para reembolso a billetera desde el detalle del pedido:
 * ya entregado (`delivered`) o fallo de proveedor (`failed` de proveedor).
 * No se reembolsan ítems en preparación ni entregas manuales pendientes.
 */
export function isItemEligibleForWalletRefund(item: {
  fulfillmentStatus: string;
  fulfillmentType: string;
}): boolean {
  if (item.fulfillmentStatus === "delivered") return true;
  return (
    item.fulfillmentStatus === "failed" &&
    (item.fulfillmentType === "provider_code" || item.fulfillmentType === "provider_topup")
  );
}

/** Reembolso directo a billetera: solo cliente registrado, pedido pagado/en preparación/completado y pago confirmado. */
export function canRefundOrderToWallet(input: {
  buyerType: string;
  orderStatus: string;
  hasConfirmedPayment: boolean;
}): boolean {
  if (input.buyerType === "guest") return false;
  if (
    input.orderStatus !== "paid" &&
    input.orderStatus !== "fulfilling" &&
    input.orderStatus !== "completed"
  ) {
    return false;
  }
  return input.hasConfirmedPayment;
}

/** ¿Se muestra «Reembolsar producto» en la fila del ítem? */
export function canRefundItemFromModal(input: {
  buyerType: string;
  orderStatus: string;
  hasConfirmedPayment: boolean;
  item: WalletRefundableItem;
  hasOperationalWalletRefundAction: boolean;
}): boolean {
  if (!canRefundOrderToWallet(input)) return false;
  if (!isItemEligibleForWalletRefund(input.item)) return false;
  if (input.hasOperationalWalletRefundAction) return false;
  return input.item.refundStatus === null || input.item.refundStatus === "rejected";
}

/**
 * ¿Se muestra «Reembolsar pedido total»? Todos los ítems no reembolsados deben
 * ser elegibles y no tener un reembolso activo (`requested|approved`).
 */
export function canRefundWholeOrderFromModal(input: {
  buyerType: string;
  orderStatus: string;
  hasConfirmedPayment: boolean;
  items: readonly WalletRefundableItem[];
}): boolean {
  if (!canRefundOrderToWallet(input)) return false;
  const nonDone = input.items.filter((item) => item.refundStatus !== "done");
  if (nonDone.length === 0) return false;
  return nonDone.every(
    (item) =>
      isItemEligibleForWalletRefund(item) &&
      (item.refundStatus === null || item.refundStatus === "rejected"),
  );
}

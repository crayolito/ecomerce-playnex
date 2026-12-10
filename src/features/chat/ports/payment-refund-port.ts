/** Tipos puros de la salida hacia Pagos. Sin `pg`, sin `next/*`, sin `server-only`. */

export type RefundRequestInput = {
  conversationId: string;
  orderId: string;
  orderItemId: string;
  reason: string | null;
  requestedByUserId: string | null;
  guestWhatsapp?: string | null;
};

export type RefundRequestResult =
  | { kind: "requested"; refundId: string }
  | { kind: "rejected"; code: string };

/**
 * AC-C10: el chat solicita el reembolso de UN ítem y **no** manda monto ni
 * destino; Pagos los resuelve en servidor y solo crea `status='requested'`.
 *
 * AC-C14: `guestWhatsapp` es opcional, solo para invitados, E.164; nunca se
 * loguea ni se devuelve al cliente.
 */
export interface PaymentRefundPort {
  requestRefund(input: RefundRequestInput): Promise<RefundRequestResult>;
}

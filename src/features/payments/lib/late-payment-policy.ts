/**
 * Predicado único de pagabilidad para confirmación de pagos (D3).
 *
 * Pagable ⇔ `status === 'pending_payment' && (expires_at === null || expires_at > now)`.
 * No hay período de gracia: el cron de expiración solo materializa lo que el
 * reloj ya declaró. `now` entra por parámetro (reloj inyectable).
 */

export type LateConfirmationReason =
  | "effective_expired"
  | "order_expired"
  | "order_cancelled"
  | "order_not_payable";

export type LateConfirmationSource =
  | "webhook"
  | "poll"
  | "admin_manual"
  | "wallet"
  | "internal";

export type OrderConfirmationInput = {
  status: string;
  expiresAt: Date | null;
  now: Date;
};

export type OrderConfirmationClassification =
  | { payable: true }
  | { payable: false; reason: LateConfirmationReason };

export function classifyOrderForConfirmation(
  input: OrderConfirmationInput,
): OrderConfirmationClassification {
  if (input.status === "pending_payment") {
    const expiresAtMs = input.expiresAt === null ? null : input.expiresAt.getTime();
    if (expiresAtMs === null || expiresAtMs > input.now.getTime()) {
      return { payable: true };
    }
    return { payable: false, reason: "effective_expired" };
  }
  if (input.status === "expired") {
    return { payable: false, reason: "order_expired" };
  }
  if (input.status === "cancelled") {
    return { payable: false, reason: "order_cancelled" };
  }
  return { payable: false, reason: "order_not_payable" };
}

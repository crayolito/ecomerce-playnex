/**
 * Log de seguridad de un `MISMATCH` de monto (spec `pagos-montos` AC-MON-17).
 * SIEMPRE emite (no opt-in): un pago en revisión sin rastro es un incidente mudo.
 * Solo identificadores y el monto del proveedor — nunca el cuerpo completo,
 * secretos ni datos personales.
 */
export type PaymentMismatchEvent = {
  paymentId: string;
  orderId: string;
  methodCode: string;
  currency: string;
  /** `payments.amount_expected::text` (representación normalizada de la BD). */
  expected: string;
  /** Monto fiat crudo del proveedor; `null` si no vino. */
  receivedRaw: string | null;
  /** Motivo interno (`payments.failure_reason`). */
  reason: string;
  source: "webhook" | "poll";
  providerRef: string | null;
  correlationId: string;
};

export type PaymentMismatchSink = (event: PaymentMismatchEvent) => void;

export const consolePaymentMismatchSink: PaymentMismatchSink = (event) => {
  console.warn(
    JSON.stringify({
      type: "security",
      event: "payment_amount_mismatch",
      at: new Date().toISOString(),
      ...event,
    }),
  );
};

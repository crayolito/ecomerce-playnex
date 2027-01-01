export type PaymentStatusTone = "success" | "warning" | "danger" | "muted";

const PAYMENT_METHOD_LABELS: Record<string, string> = {
  qr_bob: "QR Boliviano",
  wallet: "Saldo de la tienda",
  binance_pay: "Binance Pay",
};

const PAYMENT_STATUS_LABELS: Record<string, string> = {
  created: "Iniciado",
  pending: "Pendiente",
  confirmed: "Confirmado",
  late_confirmed: "Confirmado tardío",
  failed: "Falló",
  expired: "Venció",
  mismatch: "Monto no coincide",
};

const PAYMENT_STATUS_TONES: Record<string, PaymentStatusTone> = {
  created: "warning",
  pending: "warning",
  confirmed: "success",
  late_confirmed: "success",
  failed: "danger",
  mismatch: "danger",
  expired: "muted",
};

/** Etiqueta legible del método de pago; si aparece uno nuevo, muestra el código. */
export function paymentMethodLabel(methodCode: string): string {
  return PAYMENT_METHOD_LABELS[methodCode] ?? methodCode;
}

/** Etiqueta legible del estado del pago; si aparece uno nuevo, muestra el código. */
export function paymentStatusLabel(status: string): string {
  return PAYMENT_STATUS_LABELS[status] ?? status;
}

/** Tono visual para el estado del pago. */
export function paymentStatusTone(status: string): PaymentStatusTone {
  return PAYMENT_STATUS_TONES[status] ?? "muted";
}

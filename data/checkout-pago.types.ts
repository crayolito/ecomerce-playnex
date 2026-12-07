/**
 * Contrato de display para el paso QR (mock hoy; API real después).
 * Misma unidad monetaria que el carrito: centavos enteros.
 */
export type QrPaymentProps = {
  /** Centavos enteros — misma unidad que cart-view / formatVariantPrice. */
  amountCentavos: number;
  /** URL de la imagen del QR (placeholder o URL firmada de la API). */
  qrImageUrl: string;
  /** Identificador de movimiento / referencia de pago. */
  movementId: string;
  /** ISO-8601; el countdown se deriva en cliente. */
  expiresAt: string;
  /** Texto de pedido / tienda en la columna de detalles. */
  description: string;
};

export type CheckoutPaymentMethodId =
  | "binance-pay"
  | "qr-boliviano"
  | "wallet";

export type CheckoutPaymentMethodIcon =
  | { kind: "stroke"; name: "binance" | "wallet" }
  | { kind: "image"; src: string; alt: string; width: number; height: number };

export type CheckoutPaymentMethod = {
  id: CheckoutPaymentMethodId;
  name: string;
  description: string;
  icon: CheckoutPaymentMethodIcon;
  /** Monedas en las que el método aparece. */
  currencies: Array<"BOB" | "USD">;
  /** Solo `qr-boliviano` navega a pantalla QR. */
  navigatesToQr: boolean;
};

export type CheckoutPagoMocks = {
  paymentMethods: CheckoutPaymentMethod[];
  /** Campos estáticos del QR (amount se deriva de cart totals en la page). */
  qrPayment: Omit<QrPaymentProps, "amountCentavos" | "expiresAt">;
  /** Segundos iniciales del countdown mock (22:27 = 1347). */
  countdownInitialSeconds: number;
};

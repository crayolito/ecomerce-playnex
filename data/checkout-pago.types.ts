/**
 * Contrato de display de los métodos de pago (paso `/checkout/pago`).
 * El QR ya no vive acá: su monto, vencimiento y payload salen de `payments`.
 */
export type CheckoutPaymentMethodId =
  | "binance-pay"
  | "qr-boliviano"
  | "wallet";

export type CheckoutPaymentMethodIcon =
  | { kind: "stroke"; name: "binance" | "wallet" | "qr" }
  | { kind: "image"; src: string; alt: string; width: number; height: number };

export type CheckoutPaymentMethod = {
  id: CheckoutPaymentMethodId;
  name: string;
  description: string;
  icon: CheckoutPaymentMethodIcon;
  /** Monedas en las que el método aparece. */
  currencies: Array<"BOB" | "USD">;
  /** Solo `qr-boliviano` navega a la pantalla QR del pedido. */
  navigatesToQr: boolean;
};

export type CheckoutPagoMocks = {
  paymentMethods: CheckoutPaymentMethod[];
};

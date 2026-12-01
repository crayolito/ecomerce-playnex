import type { CheckoutPagoMocks } from "./checkout-pago.types";

/**
 * Fuente única de mocks para selección de método y pantalla QR.
 * Totales del pedido se derivan de `cartViewMocks.filled` en la page (no duplicar centavos).
 */
export const checkoutPagoMocks: CheckoutPagoMocks = {
  paymentMethods: [
    {
      id: "binance-pay",
      name: "Binance Pay",
      description: "Pagar con saldo de Binance.",
      icon: { kind: "stroke", name: "binance" },
      navigatesToQr: false,
    },
    {
      id: "paypal",
      name: "PayPal",
      description: "Pagar con cuenta PayPal.",
      icon: { kind: "stroke", name: "paypal" },
      navigatesToQr: false,
    },
    {
      id: "qr-boliviano",
      name: "QR Boliviano",
      description: "Escanear un código QR desde tu banco.",
      icon: {
        kind: "image",
        src: "/placeholders/pay-qr.svg",
        alt: "Logo visual de pago QR",
        width: 96,
        height: 40,
      },
      navigatesToQr: true,
    },
  ],
  qrPayment: {
    qrImageUrl: "/placeholders/qr-payment.svg",
    movementId: "mock-mov-001",
    description: "Pedido PlayNexStore",
  },
  countdownInitialSeconds: 1347,
};

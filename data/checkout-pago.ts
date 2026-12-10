import type { CheckoutPagoMocks } from "./checkout-pago.types";

/**
 * Fuente única de la lista de métodos de pago (copy + iconos).
 * Sin PayPal en lógica Pagos (spec Won't). Sin datos de QR: salen de `payments`.
 */
export const checkoutPagoMocks: CheckoutPagoMocks = {
  paymentMethods: [
    {
      id: "binance-pay",
      name: "Binance Pay",
      description: "Pagar con saldo de Binance.",
      icon: { kind: "stroke", name: "binance" },
      currencies: ["USD"],
      navigatesToQr: false,
    },
    {
      id: "qr-boliviano",
      name: "QR Boliviano",
      description: "Pagar con un código QR desde tu banco.",
      icon: {
        kind: "image",
        src: "/placeholders/pay-qr.svg",
        alt: "Logo visual de pago QR",
        width: 96,
        height: 40,
      },
      currencies: ["BOB"],
      navigatesToQr: true,
    },
    {
      id: "wallet",
      name: "Saldo de la tienda",
      description: "Pagar con tu billetera en bolivianos.",
      icon: { kind: "stroke", name: "wallet" },
      currencies: ["BOB"],
      navigatesToQr: false,
    },
  ],
};

export function methodsForCurrency(
  currency: "BOB" | "USD",
): CheckoutPagoMocks["paymentMethods"] {
  return checkoutPagoMocks.paymentMethods.filter((m) =>
    m.currencies.includes(currency),
  );
}

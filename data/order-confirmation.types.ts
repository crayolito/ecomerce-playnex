/** Tipos mock de la página de confirmación de pedido. */

import type { StoreCurrency } from "../src/lib/currency/store-currency";

export type OrderConfirmationStatus =
  | "pagado_automatico"
  | "pagado_manual";

export type OrderPaymentMethod =
  | "Transferencia"
  | "Pago QR"
  | "Tarjeta"
  | "Billetera";

export type CredentialFieldKey =
  | "Usuario"
  | "Correo"
  | "Contraseña"
  | "Perfil"
  | "Fecha de corte"
  | "Licencia";

export type CredentialField = {
  label: CredentialFieldKey;
  value: string;
};

export type OrderItemDelivery = "automatico" | "manual";

export type OrderConfirmationItem = {
  id: string;
  productName: string;
  logoUrl: string;
  /** Tipo corto de acceso visible en la fila (ej. "Acceso: Correo y contraseña"). */
  accessTypeLabel: string;
  delivery: OrderItemDelivery;
  /** Solo cuando delivery === "automatico". */
  credentials: CredentialField[] | null;
};

export type OrderConfirmation = {
  id: string;
  numero: string;
  status: OrderConfirmationStatus;
  /** ISO date YYYY-MM-DD. */
  purchasedAt: string;
  paymentMethod: OrderPaymentMethod;
  /** Moneda del pedido (`orders.currency`); nunca un literal forzado. */
  currency: StoreCurrency;
  /** Total en centavos de `currency`. */
  totalCents: number;
  items: OrderConfirmationItem[];
};

export type OrderConfirmationMocks = {
  ordersById: Record<string, OrderConfirmation>;
  usageTips: string[];
};

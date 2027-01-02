/**
 * Rutas del apartado Pagos: cada método de pago tiene su propia página
 * (`/admin/pagos/<slug>`) y su ítem en el submenú lateral, igual que Proveedores.
 */

export const PAYMENT_SECTION_SLUGS = {
  binance_pay: "binance-pay",
  qr_bob: "qr-bob",
  wallet: "wallet",
  other: "otros",
} as const;

export type PaymentSectionKey = keyof typeof PAYMENT_SECTION_SLUGS;

/** Título visible de cada sección/método. */
export const PAYMENT_SECTION_TITLES: Record<PaymentSectionKey, string> = {
  binance_pay: "Binance Pay",
  qr_bob: "QR Boliviano",
  wallet: "Saldo de la tienda",
  other: "Sin método registrado u otros métodos",
};

export function paymentSectionKeyFromSlug(slug: string): PaymentSectionKey | null {
  for (const key of Object.keys(PAYMENT_SECTION_SLUGS) as PaymentSectionKey[]) {
    if (PAYMENT_SECTION_SLUGS[key] === slug) return key;
  }
  return null;
}

export function paymentSectionHref(
  key: PaymentSectionKey,
  params?: URLSearchParams,
): string {
  const query = params ? params.toString() : "";
  return `/admin/pagos/${PAYMENT_SECTION_SLUGS[key]}${query ? `?${query}` : ""}`;
}

/** Método por defecto al entrar a `/admin/pagos`: Binance Pay. */
export const DEFAULT_PAYMENT_SECTION_KEY: PaymentSectionKey = "binance_pay";

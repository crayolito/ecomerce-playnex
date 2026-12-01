/** Código mock que aplica 10% sobre el subtotal (centavos enteros). */
export const CHECKOUT_DEMO_CODE = "DEMO10";

export type ApplyDiscountResult =
  | { ok: true; code: typeof CHECKOUT_DEMO_CODE; discountCentavos: number }
  | { ok: false; error: "invalid" };

/**
 * Aplica cupón de display en checkout.
 * DEMO10 (trim, case-sensitive) → 10% del subtotal.
 * Cualquier otro valor (incluido vacío) → inválido.
 */
export function applyCheckoutDiscountCode(
  rawCode: string,
  subtotalCentavos: number,
): ApplyDiscountResult {
  const code = rawCode.trim();
  if (code === CHECKOUT_DEMO_CODE) {
    const discountCentavos = Math.round((subtotalCentavos * 10) / 100);
    return { ok: true, code: CHECKOUT_DEMO_CODE, discountCentavos };
  }
  return { ok: false, error: "invalid" };
}

export function isValidGuestEmail(value: string): boolean {
  const email = value.trim();
  if (email.length === 0) return false;
  // Formato mínimo: local@dominio.tld (validación de UX; la real vive en servidor).
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

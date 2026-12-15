/**
 * Estado efectivo de un pedido compartido por lectura y arranque de pago (AC-R2-1).
 * Un `pending_payment` con `expires_at <= now` se comporta como `expired` aunque
 * el cron de expiración todavía no haya corrido. Es una regla pura: nunca escribe DB.
 */
export type EffectiveOrderStatusInput = {
  status: string;
  expiresAt: string | null;
};

export function computeEffectiveOrderStatus(
  input: EffectiveOrderStatusInput,
  now: Date = new Date(),
): string {
  if (input.status !== "pending_payment") return input.status;
  if (input.expiresAt === null) return input.status;
  const expiresAt = new Date(input.expiresAt);
  if (Number.isNaN(expiresAt.getTime())) return input.status;
  return expiresAt.getTime() <= now.getTime() ? "expired" : input.status;
}

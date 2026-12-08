/**
 * Destino de reembolso (puro): user → wallet BOB; guest → original_method.
 */
export function resolveRefundDestination(
  userId: string | null,
): "wallet" | "original_method" {
  return userId ? "wallet" : "original_method";
}

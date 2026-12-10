/**
 * Vencimiento del pedido en texto determinista (UTC). Se evita `Intl` con zona local
 * para que el HTML del RSC y la hidratación del cliente coincidan siempre.
 */
export function formatOrderExpiry(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "—";
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())} ${pad(date.getUTCHours())}:${pad(date.getUTCMinutes())} UTC`;
}

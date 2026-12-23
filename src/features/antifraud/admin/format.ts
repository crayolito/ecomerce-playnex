/** Helpers de presentación puros para la cola admin (sin literales visuales). */

/** Recorta ceros finales de un decimal textual sin pasar por `Number` (USDT/tasas). */
export function trimDecimal(value: string): string {
  if (!/^\d+(?:\.\d+)?$/.test(value)) return value;
  if (!value.includes(".")) return value;
  const trimmed = value.replace(/0+$/, "").replace(/\.$/, "");
  return trimmed.length > 0 ? trimmed : "0";
}

export function formatUsdtAmount(value: string): string {
  return `${trimDecimal(value)} USDT`;
}

export function formatFrozenRate(value: string): string {
  return `${trimDecimal(value)} Bs/USD`;
}

/** Fecha determinística (UTC, primer día del timestamp de Postgres). */
export function formatQueueDate(value: string): string {
  return /^\d{4}-\d{2}-\d{2}/.test(value) ? value.slice(0, 10) : value;
}

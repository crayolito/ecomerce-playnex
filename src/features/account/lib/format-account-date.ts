/**
 * Formatea una fecha ISO (YYYY-MM-DD) a display es-BO.
 * Sin inventar zona horaria: usa medianoche UTC del día indicado.
 */
export function formatAccountDate(isoDate: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate);
  if (!match) {
    throw new Error(`formatAccountDate: fecha inválida (${isoDate})`);
  }

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));

  return new Intl.DateTimeFormat("es-BO", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).format(date);
}

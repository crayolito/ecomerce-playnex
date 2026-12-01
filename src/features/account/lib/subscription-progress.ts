export type RenewalUrgency = "ok" | "soon" | "urgent";

/** Parsea `YYYY-MM-DD` como medianoche UTC (mocks de cuenta). */
export function parseAccountDateUtc(isoDate: string): Date {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate);
  if (!match) {
    throw new Error(`parseAccountDateUtc: fecha inválida ${isoDate}`);
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  return new Date(Date.UTC(year, month - 1, day));
}

/**
 * Días de calendario restantes hasta el corte (UTC).
 * Negativo si ya venció.
 */
export function daysUntilCutoff(
  fechaCorteIso: string,
  today: Date,
): number {
  const cutoff = parseAccountDateUtc(fechaCorteIso);
  const todayUtc = Date.UTC(
    today.getUTCFullYear(),
    today.getUTCMonth(),
    today.getUTCDate(),
  );
  const msPerDay = 24 * 60 * 60 * 1000;
  return Math.round((cutoff.getTime() - todayUtc) / msPerDay);
}

export function renewalUrgency(daysLeft: number): RenewalUrgency {
  if (daysLeft > 7) return "ok";
  if (daysLeft >= 3) return "soon";
  return "urgent";
}

/**
 * Progreso 0–100 del periodo inicio→corte (tiempo ya transcurrido).
 */
export function subscriptionElapsedPercent(
  fechaInicioIso: string,
  fechaCorteIso: string,
  today: Date,
): number {
  const start = parseAccountDateUtc(fechaInicioIso).getTime();
  const end = parseAccountDateUtc(fechaCorteIso).getTime();
  if (end <= start) return 100;

  const todayUtc = Date.UTC(
    today.getUTCFullYear(),
    today.getUTCMonth(),
    today.getUTCDate(),
  );

  if (todayUtc <= start) return 0;
  if (todayUtc >= end) return 100;

  const ratio = (todayUtc - start) / (end - start);
  return Math.min(100, Math.max(0, Math.round(ratio * 100)));
}

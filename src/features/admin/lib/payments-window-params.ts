import { DEFAULT_DASHBOARD_DAYS } from "../application/get-dashboard-metrics";

const DAYS_PATTERN = /^\d{1,3}$/;
const PAGE_PATTERN = /^\d{1,6}$/;
const ISO_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

export type RawPaymentsSearchParams = Record<string, string | string[] | undefined>;

export type PaymentsWindowInput = {
  days: number;
  from?: string;
  to?: string;
};

function single(raw: string | string[] | undefined): string | undefined {
  return Array.isArray(raw) ? raw[0] : raw;
}

/** `?days` inválido o fuera de 1..365 ⇒ ventana por defecto, nunca rompe el render. */
function parseDays(raw: string | string[] | undefined): number {
  const value = single(raw);
  if (!value || !DAYS_PATTERN.test(value)) return DEFAULT_DASHBOARD_DAYS;
  const days = Number(value);
  return days >= 1 && days <= 365 ? days : DEFAULT_DASHBOARD_DAYS;
}

/** `?page` inválido o fuera de 1..100000 ⇒ página 1. */
export function parsePaymentsPage(raw: string | string[] | undefined): number {
  const value = single(raw);
  if (!value || !PAGE_PATTERN.test(value)) return 1;
  const page = Number(value);
  return page >= 1 && page <= 100_000 ? page : 1;
}

/**
 * Ventana del apartado Pagos: `?from=`/`?to=` (rango personalizado, ambos
 * presentes y con forma ISO) gana sobre `?days`; si falta o está mal formado
 * cae a días.
 */
export function parsePaymentsWindow(raw: RawPaymentsSearchParams): PaymentsWindowInput {
  const from = single(raw.from);
  const to = single(raw.to);
  if (from && to && ISO_DATE_PATTERN.test(from) && ISO_DATE_PATTERN.test(to)) {
    return { days: DEFAULT_DASHBOARD_DAYS, from, to };
  }
  return { days: parseDays(raw.days) };
}

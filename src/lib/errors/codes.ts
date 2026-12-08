export const UNAUTHENTICATED = "UNAUTHENTICATED";
export const FORBIDDEN = "FORBIDDEN";
export const RATE_LIMITED = "RATE_LIMITED";
export const INVALID_CREDENTIALS = "INVALID_CREDENTIALS";
export const VALIDATION_FAILED = "VALIDATION_FAILED";

export const ERROR_HTTP_STATUS: Record<string, number> = {
  [UNAUTHENTICATED]: 401,
  [FORBIDDEN]: 403,
  [RATE_LIMITED]: 429,
  [INVALID_CREDENTIALS]: 401,
  [VALIDATION_FAILED]: 422,
  CONFIG_MISSING: 500,
};

export type AccesoError = {
  code: string;
  title?: string;
  detail?: string;
  correlationId: string;
  fields?: Record<string, string[]>;
  retryAfterSec?: number;
};

const DEFAULT_TITLES: Record<string, string> = {
  [UNAUTHENTICATED]: "No autenticado",
  [FORBIDDEN]: "Sin permiso",
  [RATE_LIMITED]: "Demasiadas solicitudes",
  [INVALID_CREDENTIALS]: "Credenciales inválidas",
  [VALIDATION_FAILED]: "Validación fallida",
  CONFIG_MISSING: "Configuración incompleta",
};

export function defaultTitleForCode(code: string): string {
  return DEFAULT_TITLES[code] ?? "Error";
}

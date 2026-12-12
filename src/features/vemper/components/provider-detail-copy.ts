/**
 * Copy de la pantalla del proveedor (AC-SEG-2): el usuario ve español y, como
 * único dato técnico, el `correlationId`. Ningún mensaje del proveedor, stack ni
 * SQL llega al navegador.
 */

const ACTION_COPY: Record<string, string> = {
  PROVIDER_PRODUCT_INVALID: "El producto no cumple el formato; revisá los motivos.",
  RATE_LIMITED: "Demasiados intentos; esperá unos minutos.",
  PROVIDER_DISABLED: "El proveedor está deshabilitado.",
  SYNC_IN_PROGRESS: "Ya hay un sync en curso.",
  PROVIDER_UNAVAILABLE: "El proveedor no está disponible en este momento.",
  PROVIDER_SYNC_COOLDOWN: "Esperá unos minutos antes de volver a sincronizar.",
  PROVIDER_SYNC_RATE_LIMITED: "Llegaste al límite de syncs manuales por hora; esperá.",
  PROVIDER_ACCOUNT_NOT_FOUND: "El proveedor no existe.",
  CATEGORY_NOT_FOUND: "Elegí una categoría local válida.",
  VARIANT_POLICY_VIOLATION: "La variante o el plan no admite ese vínculo.",
  VARIANT_NOT_FOUND: "No se encontró la variante o el plan.",
  VALIDATION_FAILED: "Revisá los datos enviados.",
  UNAUTHORIZED: "Tu sesión no tiene permiso para esta acción.",
};

export function actionErrorMessage(code: string, correlationId: string): string {
  const text = ACTION_COPY[code] ?? "No se pudo completar la acción.";
  return `${text} (ref. ${correlationId})`;
}

const REASON_COPY: Record<string, string> = {
  PRICE_ID_MISSING: "Falta el id de precio",
  PRODUCT_ID_MISSING: "Falta el id de producto",
  TITLE_MISSING: "Falta el título",
  COST_MISSING: "Falta el costo",
  COST_NOT_POSITIVE: "El costo no es positivo",
  CURRENCY_NOT_USD: "La moneda no es USD",
  IMAGE_MISSING: "Falta la imagen",
  IMAGE_NOT_HTTPS: "La imagen no es HTTPS",
  ADDITIONAL_FIELD_KEY_INVALID: "Campo adicional con clave inválida",
  ADDITIONAL_FIELDS_TOO_MANY: "Demasiados campos adicionales",
  INPUT_SCHEMA_INVALID: "El esquema de datos del producto es inválido",
  INPUT_SCHEMA_KEY_NOT_OFFERED: "El esquema pide un campo que el proveedor no ofrece",
  INPUT_SCHEMA_REQUIRED_MISSING: "Falta un campo obligatorio del esquema",
  IS_TRIAL: "Es una prueba y no se publica",
  DURATION_MISSING: "Falta la duración",
  DUPLICATE_PRICE_ID: "Id de precio duplicado",
};

/** Motivo de invalidación en español; un código nuevo cae al código, nunca a vacío. */
export function validationReasonCopy(code: string): string {
  return REASON_COPY[code] ?? code;
}

export type ResultTone = "ok" | "error";

export type ResultState = { tone: ResultTone; text: string } | null;

/** Resumen del import para el `aria-live`: importados, omitidos y motivos. */
export function importSummaryText(result: {
  imported: Array<{ externalPriceId: string }>;
  skipped: Array<{ externalPriceId: string; reason: string }>;
}): string {
  const parts = [`Importados: ${result.imported.length}`];
  if (result.skipped.length > 0) {
    const reasons = new Map<string, number>();
    for (const item of result.skipped) {
      reasons.set(item.reason, (reasons.get(item.reason) ?? 0) + 1);
    }
    const detail = [...reasons.entries()].map(([reason, count]) => `${reason} ×${count}`).join(", ");
    parts.push(`Omitidos: ${result.skipped.length} (${detail})`);
  }
  return parts.join(" · ");
}

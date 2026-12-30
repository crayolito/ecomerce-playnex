import { parseInputSchema, INPUT_SCHEMA_MAX_FIELDS } from "../../product-detail/lib/input-schema";

/**
 * Validador puro del catálogo del proveedor (AC-VAL-1). Determinista: mismo ítem ⇒ mismo
 * resultado, sin IO y sin completar datos a mano (un dato ausente es inválido).
 *
 * Los motivos viajan con un código estable (UI los traduce a español); nunca se expone el
 * texto crudo del proveedor.
 */

/** Mismo patrón que `input_schema` v1: keys reales del proveedor, snake_case. */
const FIELD_KEY_RE = /^[a-z][a-z0-9_-]{0,39}$/;

export type ValidationReasonCode =
  | "PRICE_ID_MISSING"
  | "PRODUCT_ID_MISSING"
  | "TITLE_MISSING"
  | "COST_MISSING"
  | "COST_NOT_POSITIVE"
  | "CURRENCY_NOT_USD"
  | "IMAGE_MISSING"
  | "IMAGE_NOT_HTTPS"
  | "ADDITIONAL_FIELD_KEY_INVALID"
  | "ADDITIONAL_FIELDS_TOO_MANY"
  | "INPUT_SCHEMA_INVALID"
  | "INPUT_SCHEMA_KEY_NOT_OFFERED"
  | "INPUT_SCHEMA_REQUIRED_MISSING"
  | "IS_TRIAL"
  | "DURATION_MISSING"
  | "DUPLICATE_PRICE_ID";

export type ValidationReason = {
  code: ValidationReasonCode;
  field: string;
};

export type ProviderItemInput = {
  provider: string;
  /** ítem comprable (Central One/Hexz) / plan `id` (ZonaMovie): la identidad del ítem. */
  externalPriceId: string | null;
  /** `product_id` del proveedor, cuando existe. */
  externalProductId: string | null;
  title: string | null;
  /** Costo canónico en USD (ya convertido por el sync). */
  cost: string | null;
  /** Moneda en la que el proveedor cobra el ítem (`USD` en Central One/Hexz, `CREDITS` en ZonaMovie). */
  sourceCurrency: string | null;
  imageUrl: string | null;
  /** Keys reales que el proveedor exige (`additional_fields_required`). */
  additionalFields: Record<string, unknown> | null;
  /** v1: campos que el comprador completa. `[]` es válido (ZonaMovie genera credenciales). */
  inputSchema: unknown;
  isTrial: boolean;
  duration: { days: number | null; hours: number | null; months: number | null };
  /** Ya visto en este mismo lote (duplicado por `external_price_id`). */
  duplicate: boolean;
};

export type ProviderItemValidation = {
  status: "valid" | "invalid";
  reasons: ValidationReason[];
};

function reason(code: ValidationReasonCode, field: string): ValidationReason {
  return { code, field };
}

/**
 * Reglas por proveedor:
 * - Central One / Hexz: exigen `product_id`, costo > 0 en USD; la imagen es opcional (fallback) y se valida https si viene; el `input_schema` sólo puede usar keys que el proveedor ofrece y debe incluir las requeridas.
 * - ZonaMovie: plan de prueba y plan sin duración son inválidos; el `input_schema` debe ir
 *   vacío (el proveedor genera usuario/contraseña) — un schema con campos se rechaza.
 */
export function validateProviderItem(item: ProviderItemInput): ProviderItemValidation {
  const reasons: ValidationReason[] = [];

  if (item.duplicate) reasons.push(reason("DUPLICATE_PRICE_ID", "external_price_id"));
  if (!item.externalPriceId) reasons.push(reason("PRICE_ID_MISSING", "external_price_id"));
  if (!item.title) reasons.push(reason("TITLE_MISSING", "title"));

  const cost = item.cost === null ? null : Number(item.cost);
  if (cost === null || !Number.isFinite(cost)) reasons.push(reason("COST_MISSING", "cost"));
  else if (cost <= 0) reasons.push(reason("COST_NOT_POSITIVE", "cost"));

  if (item.sourceCurrency !== "USD") reasons.push(reason("CURRENCY_NOT_USD", "currency"));

  if (item.provider === "centralone" || item.provider === "hexz") {
    // Central One no expone imagen y Hexz puede no traer logo: el fallback de
    // tienda cubre el hueco; sólo se valida HTTPS si la URL viene presente.
    if (!item.externalProductId) reasons.push(reason("PRODUCT_ID_MISSING", "external_product_id"));
    if (item.imageUrl && !item.imageUrl.startsWith("https://")) {
      reasons.push(reason("IMAGE_NOT_HTTPS", "image"));
    }
  }

  if (item.additionalFields !== null) {
    const keys = Object.keys(item.additionalFields);
    if (keys.length > INPUT_SCHEMA_MAX_FIELDS) {
      reasons.push(reason("ADDITIONAL_FIELDS_TOO_MANY", "additional_fields"));
    }
    for (const key of keys) {
      if (!FIELD_KEY_RE.test(key)) reasons.push(reason("ADDITIONAL_FIELD_KEY_INVALID", `additional_fields.${key}`));
    }
  }

  const parsed = parseInputSchema(item.inputSchema ?? []);
  if (!parsed.ok) {
    reasons.push(reason("INPUT_SCHEMA_INVALID", "input_schema"));
  } else if (item.provider === "centralone" || item.provider === "hexz") {
    const offered = new Set(Object.keys(item.additionalFields ?? {}));
    for (const field of parsed.fields) {
      if (!offered.has(field.key)) {
        reasons.push(reason("INPUT_SCHEMA_KEY_NOT_OFFERED", `input_schema.${field.key}`));
      }
    }
    for (const [key, spec] of Object.entries(item.additionalFields ?? {})) {
      const required =
        typeof spec === "object" && spec !== null && (spec as { required?: unknown }).required === true;
      const present = new Set(parsed.fields.map((field) => field.key));
      if (required && !present.has(key)) {
        reasons.push(reason("INPUT_SCHEMA_REQUIRED_MISSING", `input_schema.${key}`));
      }
    }
  } else if (item.provider === "zonamovie" && parsed.fields.length > 0) {
    // ZonaMovie entrega credenciales propias: no hay datos que pedir al comprador.
    reasons.push(reason("INPUT_SCHEMA_INVALID", "input_schema"));
  }

  if (item.isTrial) reasons.push(reason("IS_TRIAL", "is_trial"));

  if (item.provider === "zonamovie") {
    const hasDuration =
      (item.duration.days ?? 0) > 0 || (item.duration.hours ?? 0) > 0 || (item.duration.months ?? 0) > 0;
    if (!hasDuration) reasons.push(reason("DURATION_MISSING", "duration"));
  }

  return { status: reasons.length === 0 ? "valid" : "invalid", reasons };
}

/** Marca duplicados por `external_price_id` dentro de un lote (el último visto no "salva" al previo). */
export function markDuplicatePriceIds<T extends { externalPriceId: string | null }>(items: T[]): boolean[] {
  const seen = new Set<string>();
  return items.map((item) => {
    if (item.externalPriceId === null) return false;
    const duplicate = seen.has(item.externalPriceId);
    seen.add(item.externalPriceId);
    return duplicate;
  });
}

/** Copy en español de cada motivo (AC-VAL-2: el texto crudo del proveedor no viaja). */
export const VALIDATION_REASON_LABELS: Record<ValidationReasonCode, string> = {
  PRICE_ID_MISSING: "Falta el identificador del precio",
  PRODUCT_ID_MISSING: "Falta el identificador del producto",
  TITLE_MISSING: "Falta el título",
  COST_MISSING: "Falta el costo",
  COST_NOT_POSITIVE: "El costo no es mayor a cero",
  CURRENCY_NOT_USD: "La moneda del costo no es USD",
  IMAGE_MISSING: "Falta la imagen",
  IMAGE_NOT_HTTPS: "La imagen no usa HTTPS",
  ADDITIONAL_FIELD_KEY_INVALID: "Hay un campo con nombre inválido",
  ADDITIONAL_FIELDS_TOO_MANY: "Hay demasiados campos adicionales",
  INPUT_SCHEMA_INVALID: "El esquema de campos del comprador es inválido",
  INPUT_SCHEMA_KEY_NOT_OFFERED: "El esquema pide un campo que el proveedor no acepta",
  INPUT_SCHEMA_REQUIRED_MISSING: "El esquema no incluye un campo obligatorio del proveedor",
  IS_TRIAL: "Es un plan de prueba",
  DURATION_MISSING: "El plan no indica duración",
  DUPLICATE_PRICE_ID: "El identificador está repetido en el lote",
};

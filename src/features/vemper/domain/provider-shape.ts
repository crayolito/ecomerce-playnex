/** Helpers puros compartidos por los normalizadores de proveedores v1. */

export type Rec = Record<string, unknown>;

export function asRecord(value: unknown): Rec | null {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Rec)
    : null;
}

export function str(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

export function num(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && /^-?\d+(\.\d+)?$/.test(value.trim())) {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

export function bool(value: unknown): boolean | null {
  return typeof value === "boolean" ? value : null;
}

export function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

/**
 * Conserva el string decimal de 4 decimales que viaja en la API (sin pasar por
 * float): si viene con menos decimales se completa con ceros; inválido ⇒ null.
 */
export function normalizeDecimal4(value: unknown): string | null {
  if (typeof value === "number") {
    if (!Number.isFinite(value)) return null;
    const fixed = value.toFixed(4);
    return /^-?\d+\.\d{4}$/.test(fixed) ? fixed : null;
  }
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  const match = /^(-?\d+)(?:\.(\d{1,4}))?$/.exec(trimmed);
  if (!match) return null;
  const fraction = (match[2] ?? "").padEnd(4, "0");
  return `${match[1]}.${fraction}`;
}

export type NormalizedProviderBalance = {
  balance: number | null;
};

/** `GET /balance` → `{ balance }` (USD numérico; `available_balance` manda). */
export function normalizeUsdBalance(body: unknown): NormalizedProviderBalance {
  const record = asRecord(body);
  if (!record) return { balance: null };
  const parsed = num(record.available_balance) ?? num(record.balance);
  return { balance: parsed };
}

export type NormalizedProviderCategory = {
  externalCategoryId: string;
  name: string | null;
};

export type NormalizedProviderCatalogItem = {
  /** Identificador comprable que se manda como `catalog_item_id`. */
  externalPriceId: string;
  /** Identificador de producto del proveedor. */
  externalProductId: string | null;
  title: string | null;
  /** Nombre específico de la variante/plan (si el proveedor lo distingue). */
  externalName: string | null;
  /** Costo USD como string de 4 decimales (o null si no vino). */
  cost: string | null;
  stock: number | null;
  isActive: boolean;
  imageUrl: string | null;
  categoryExternalIds: string[];
  categoryName: string | null;
  additionalFields: Rec;
  raw: Rec;
};

export type NormalizedProviderCatalogPage = {
  items: NormalizedProviderCatalogItem[];
  nextCursor: string | null;
};

export type NormalizedProviderOrderItem = {
  externalLineId: string | null;
  catalogItemId: string | null;
  status: string | null;
  quantity: number | null;
  deliveredCount: number;
  deliveredQuantity: number | null;
  remainingQuantity: number | null;
  waitingForStock: boolean;
  failureCode: string | null;
  codes: string[];
};

export type NormalizedProviderOrder = {
  id: string | null;
  referenceCode: string | null;
  idempotencyKey: string | null;
  status: string | null;
  actionRequiredReason: string | null;
  waitingForStock: boolean;
  priceConfirmationRequired: boolean;
  failureCode: string | null;
  total: string | null;
  items: NormalizedProviderOrderItem[];
  codes: string[];
};

/** `target_schema` / `target_fields` → specs por key para el input_schema v1. */
export function additionalFieldsFromTarget(
  targetSchema: unknown,
  targetFields: unknown,
): Rec {
  const fields: Rec = {};
  const schemaList = asArray(targetSchema);
  if (schemaList.length > 0) {
    for (const rawField of schemaList) {
      const field = asRecord(rawField);
      if (!field) continue;
      const key = str(field.key);
      if (!key) continue;
      const spec: Rec = {
        required: field.required === false ? false : true,
      };
      const type = str(field.type);
      if (type) spec.type = type;
      const label = str(field.label);
      if (label) spec.label = label;
      if (Array.isArray(field.options)) {
        spec.options = field.options;
      }
      fields[key] = spec;
    }
    return fields;
  }
  for (const rawKey of asArray(targetFields)) {
    const key = str(rawKey);
    if (key) fields[key] = { required: true };
  }
  return fields;
}

export function extractCodesList(value: unknown): string[] {
  const codes: string[] = [];
  for (const entry of asArray(value)) {
    if (typeof entry === "string" && entry.trim()) {
      codes.push(entry.trim());
      continue;
    }
    const record = asRecord(entry);
    if (!record) continue;
    if (typeof record.code === "string" && record.code.trim()) {
      codes.push(record.code.trim());
      continue;
    }
    for (const inner of asArray(record.codes)) {
      if (typeof inner === "string" && inner.trim()) codes.push(inner.trim());
    }
  }
  return codes;
}

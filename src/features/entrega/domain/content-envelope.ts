import type { DeliveryField } from "./types";

/**
 * Envelope v1 del contenido entregado + aplanado de vista.
 * - Almacenamiento: passthrough (no valida, no normaliza, no reescribe).
 * - Vista: límites SOLO de presentación; el blob almacenado nunca se muta.
 */

export const VIEW_MAX_ROWS = 50;
export const VIEW_MAX_D2_FIELDS = 20;
export const VIEW_MAX_LABEL = 40;
export const VIEW_MAX_VALUE = 2000;
export const MANUAL_MAX_FIELDS = 20;
export const MANUAL_MAX_VALUE = 2000;

export type StockEnvelopeV1 = { v: 1; kind: "stock"; units: unknown[] };
export type ManualEnvelopeV1 = { v: 1; kind: "manual"; fields: DeliveryField[] };
export type ProviderEnvelopeV1 = { v: 1; kind: "provider"; result: unknown };
export type DeliveredContentV1 =
  | StockEnvelopeV1
  | ManualEnvelopeV1
  | ProviderEnvelopeV1;

type UnknownRecord = Record<string, unknown>;

export function buildStockEnvelope(units: unknown[]): StockEnvelopeV1 {
  return { v: 1, kind: "stock", units: [...units] };
}

export function buildManualEnvelope(fields: DeliveryField[]): ManualEnvelopeV1 {
  return { v: 1, kind: "manual", fields: fields.map((field) => ({ ...field })) };
}

export function buildProviderEnvelope(result: unknown): ProviderEnvelopeV1 {
  return { v: 1, kind: "provider", result };
}

function isRecord(value: unknown): value is UnknownRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isPrimitive(value: unknown): value is string | number | boolean {
  return typeof value === "string" || typeof value === "number" || typeof value === "boolean";
}

function truncate(value: string, max: number): string {
  if (value.length <= max) return value;
  return value.slice(0, max);
}

function pushRow(
  rows: DeliveryField[],
  label: string,
  value: string,
): void {
  if (rows.length >= VIEW_MAX_ROWS) return;
  rows.push({
    label: truncate(label, VIEW_MAX_LABEL),
    value: truncate(value, VIEW_MAX_VALUE),
  });
}

/** Unidad Admin D2: `{ v: 1, fields: [{label,value}] }`. */
function isD2Unit(value: unknown): value is { v: 1; fields: unknown[] } {
  return isRecord(value) && value.v === 1 && Array.isArray(value.fields);
}

function flattenD2Unit(unit: { fields: unknown[] }, rows: DeliveryField[]): void {
  let added = 0;
  for (const field of unit.fields) {
    if (added >= VIEW_MAX_D2_FIELDS || rows.length >= VIEW_MAX_ROWS) break;
    if (!isRecord(field)) continue;
    if (typeof field.label !== "string" || typeof field.value !== "string") continue;
    pushRow(rows, field.label, field.value);
    added += 1;
  }
}

const ACCOUNT_LABEL_ORDER = ["Correo", "Contraseña"];

function d2Fields(unit: unknown): DeliveryField[] {
  if (!isD2Unit(unit)) return [];
  const fields: DeliveryField[] = [];
  for (const field of unit.fields) {
    if (!isRecord(field) || typeof field.label !== "string" || typeof field.value !== "string") return [];
    fields.push({ label: field.label, value: field.value });
  }
  return fields;
}

/**
 * Vista de Cuentas/Códigos inmediatos: etiquetas fijas, numeradas si hay varias unidades y sin
 * tope de filas (un pedido manual admite 999 unidades y el comprador debe verlas todas).
 * `null` si alguna unidad no tiene esa forma: rige el aplanado general.
 */
function flattenPoolUnits(units: unknown[], productType: string | null): DeliveryField[] | null {
  if ((productType !== "account_pool" && productType !== "code_pool") || units.length === 0) return null;
  const several = units.length > 1;
  const rows: DeliveryField[] = [];
  for (const [index, unit] of units.entries()) {
    const fields = d2Fields(unit);
    const number = index + 1;
    if (productType === "code_pool") {
      if (fields.length !== 1) return null;
      rows.push({
        label: several ? `Código ${number}` : "Código",
        value: truncate(fields[0].value, VIEW_MAX_VALUE),
      });
      continue;
    }
    if (fields.length !== ACCOUNT_LABEL_ORDER.length) return null;
    for (const label of ACCOUNT_LABEL_ORDER) {
      const field = fields.find((candidate) => candidate.label === label);
      if (!field) return null;
      rows.push({
        label: several ? `Unidad ${number} · ${label}` : label,
        value: truncate(field.value, VIEW_MAX_VALUE),
      });
    }
  }
  return rows;
}

/** Fallback no-D2: primitivas → una fila; objetos → una fila por clave. */
function flattenFallback(value: unknown, rows: DeliveryField[], labelPrefix: string): void {
  if (rows.length >= VIEW_MAX_ROWS) return;
  if (isPrimitive(value)) {
    pushRow(rows, labelPrefix, String(value));
    return;
  }
  if (Array.isArray(value)) {
    pushRow(rows, labelPrefix, JSON.stringify(value));
    return;
  }
  if (isRecord(value)) {
    let keys = 0;
    for (const [key, nested] of Object.entries(value)) {
      if (keys >= VIEW_MAX_D2_FIELDS || rows.length >= VIEW_MAX_ROWS) break;
      keys += 1;
      if (isPrimitive(nested)) {
        pushRow(rows, key, String(nested));
      } else if (nested !== undefined) {
        pushRow(rows, key, JSON.stringify(nested));
      }
    }
    return;
  }
}

/**
 * Aplana contenido entregado a filas `{label,value}` (AC-E13/AC-E14).
 * Nunca devuelve el blob, bytes, `v` ni JSON crudo.
 * `productType` (`manual_fulfillment_type`) solo da formato al stock propio; se usa al leer para
 * no alterar el envelope guardado.
 */
export function flattenForView(content: unknown, productType: string | null = null): DeliveryField[] {
  const rows: DeliveryField[] = [];
  if (!isRecord(content)) {
    flattenFallback(content, rows, "Contenido");
    return rows;
  }

  const kind = typeof content.kind === "string" ? content.kind : null;

  if (kind === "manual" || (kind === null && Array.isArray(content.fields))) {
    const fields = Array.isArray(content.fields) ? content.fields : [];
    let added = 0;
    for (const field of fields) {
      if (added >= MANUAL_MAX_FIELDS || rows.length >= VIEW_MAX_ROWS) break;
      if (!isRecord(field)) continue;
      if (typeof field.label !== "string" || typeof field.value !== "string") continue;
      pushRow(rows, field.label, field.value);
      added += 1;
    }
    return rows;
  }

  if (kind === "stock" && Array.isArray(content.units)) {
    const poolRows = flattenPoolUnits(content.units, productType);
    if (poolRows) return poolRows;
    content.units.forEach((unit, index) => {
      if (rows.length >= VIEW_MAX_ROWS) return;
      if (isD2Unit(unit)) {
        flattenD2Unit(unit, rows);
        return;
      }
      flattenFallback(unit, rows, `Código ${index + 1}`);
    });
    return rows;
  }

  if (kind === "provider") {
    flattenFallback(content.result, rows, "Resultado");
    return rows;
  }

  flattenFallback(content, rows, "Contenido");
  return rows;
}

/** Validación de campos de entrega manual (1..20, no vacíos, value ≤ 2000). */
export function normalizeManualFields(input: unknown): DeliveryField[] | null {
  if (!Array.isArray(input) || input.length < 1 || input.length > MANUAL_MAX_FIELDS) {
    return null;
  }
  const fields: DeliveryField[] = [];
  for (const field of input) {
    if (!isRecord(field)) return null;
    if (typeof field.label !== "string" || typeof field.value !== "string") return null;
    const label = field.label.trim();
    const value = field.value.trim();
    if (!label || !value) return null;
    if (label.length > VIEW_MAX_LABEL || value.length > MANUAL_MAX_VALUE) return null;
    fields.push({ label, value });
  }
  return fields;
}

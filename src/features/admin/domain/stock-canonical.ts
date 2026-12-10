/**
 * Forma canónica del payload v1 para el `content_hash` (AC-INV-6).
 *
 * Determinista: mismo contenido ⇒ mismos bytes, sin importar orden de campos ni
 * espacios accidentales. El hash se calcula sobre esto (nunca sobre el blob
 * cifrado, que es no determinista por el IV).
 */
import { normalizeText, type UnitPayloadV1 } from "./stock-payload";

function compareText(a: string, b: string): number {
  if (a === b) return 0;
  return a < b ? -1 : 1;
}

/**
 * `JSON.stringify({ v: 1, fields })` con `fields` normalizados (trim + NFC) y
 * ordenados por (`label`, `value`). Claves fijas: el orden del objeto es el del
 * literal, no depende del motor.
 */
export function canonicalizeUnit(payload: UnitPayloadV1): string {
  const fields = payload.fields
    .map((field) => ({
      label: normalizeText(field.label),
      value: normalizeText(field.value),
    }))
    .sort((a, b) =>
      a.label === b.label ? compareText(a.value, b.value) : compareText(a.label, b.label),
    );
  return JSON.stringify({ v: 1, fields });
}

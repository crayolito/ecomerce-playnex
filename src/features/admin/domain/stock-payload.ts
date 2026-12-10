/**
 * Payload de unidad de stock propio — contrato v1 (AC-INV-1).
 *
 * `{ v: 1, fields: [{ label, value }] }` es el mismo formato que produce la
 * entrega manual y es lo único que Admin importa (RECONCILIAR-2 cerrado).
 * Los límites son de datos, no de presentación: se aplican al importar.
 */

export const MAX_FIELDS = 20;
export const MAX_LABEL_LENGTH = 40;
export const MAX_VALUE_LENGTH = 2000;
export const MAX_PAYLOAD_BYTES = 4096;

export type UnitField = { label: string; value: string };
export type UnitPayloadV1 = { v: 1; fields: UnitField[] };

/** Rechazo estructural por fila; `detail` nunca contiene el valor importado. */
export type UnitRejectReason =
  | "EMPTY_PAYLOAD"
  | "TOO_MANY_FIELDS"
  | "FIELD_INVALID"
  | "LABEL_TOO_LONG"
  | "VALUE_TOO_LONG"
  | "BLOB_TOO_LARGE";

export type UnitValidation =
  | { ok: true; payload: UnitPayloadV1 }
  | { ok: false; reason: UnitRejectReason; detail: string };

/** Normalización común del payload y del hash: trim + NFC. */
export function normalizeText(value: string): string {
  return value.trim().normalize("NFC");
}

export function utf8ByteLength(value: string): number {
  return new TextEncoder().encode(value).length;
}

function reject(reason: UnitRejectReason, detail: string): UnitValidation {
  return { ok: false, reason, detail };
}

/**
 * Valida y normaliza un payload candidato.
 * Un rechazo describe la fila por su forma (`label length 41`), nunca por su
 * contenido: el valor puede ser una credencial.
 */
export function validateUnitPayload(
  input: ReadonlyArray<{ label: unknown; value: unknown }>,
): UnitValidation {
  if (input.length === 0) return reject("EMPTY_PAYLOAD", "no fields");
  if (input.length > MAX_FIELDS) {
    return reject("TOO_MANY_FIELDS", `field count ${input.length}`);
  }

  const fields: UnitField[] = [];
  for (let index = 0; index < input.length; index += 1) {
    const { label, value } = input[index];
    if (typeof label !== "string" || typeof value !== "string") {
      return reject("FIELD_INVALID", `field ${index + 1} is not text`);
    }
    const normalizedLabel = normalizeText(label);
    const normalizedValue = normalizeText(value);
    if (!normalizedLabel) return reject("FIELD_INVALID", `field ${index + 1} label is empty`);
    if (!normalizedValue) return reject("FIELD_INVALID", `field ${index + 1} value is empty`);
    if (normalizedLabel.length > MAX_LABEL_LENGTH) {
      return reject("LABEL_TOO_LONG", `field ${index + 1} label length ${normalizedLabel.length}`);
    }
    if (normalizedValue.length > MAX_VALUE_LENGTH) {
      return reject("VALUE_TOO_LONG", `field ${index + 1} value length ${normalizedValue.length}`);
    }
    fields.push({ label: normalizedLabel, value: normalizedValue });
  }

  const payload: UnitPayloadV1 = { v: 1, fields };
  const bytes = utf8ByteLength(JSON.stringify(payload));
  if (bytes > MAX_PAYLOAD_BYTES) return reject("BLOB_TOO_LARGE", `payload bytes ${bytes}`);

  return { ok: true, payload };
}

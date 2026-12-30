import type { InputSchemaFieldV1 } from "../../product-detail/lib/input-schema";

const MAX_LABEL_LENGTH = 80;
const MAX_OPTION_VALUE_LENGTH = 120;
const MAX_OPTION_LABEL_LENGTH = 120;
const INPUT_TYPES = new Set(["text", "number", "email", "textarea", "select"]);

function cleanText(value: unknown, maxLength: number): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  return trimmed.slice(0, maxLength);
}

function normalizeOptions(raw: unknown): Array<{ value: string; label: string }> | null {
  if (!Array.isArray(raw)) return null;
  const options: Array<{ value: string; label: string }> = [];
  const seenValues = new Set<string>();
  for (const entry of raw) {
    if (options.length >= 100) break;
    if (entry === null || typeof entry !== "object") continue;
    const record = entry as Record<string, unknown>;
    const rawValue =
      typeof record.value === "string" || typeof record.value === "number"
        ? String(record.value).trim()
        : "";
    if (!rawValue) continue;
    const value = rawValue.slice(0, MAX_OPTION_VALUE_LENGTH);
    if (seenValues.has(value)) continue;
    seenValues.add(value);
    const label =
      cleanText(record.label, MAX_OPTION_LABEL_LENGTH) ?? value.slice(0, MAX_OPTION_LABEL_LENGTH);
    options.push({ value, label });
  }
  return options.length > 0 ? options : null;
}

/**
 * Genera el `input_schema` v1 desde los campos declarados por el proveedor
 * (AC-VAL-4 / S3). Conserva keys reales, requerido, label, tipo y opciones de
 * `select`; un select sin opciones válidas cae a `text` para no perder el
 * campo (el admin lo edita después).
 */
export function buildInputSchemaFromProviderFields(
  fields: Record<string, unknown> | null,
): InputSchemaFieldV1[] {
  if (!fields) return [];
  const schema: InputSchemaFieldV1[] = [];
  for (const key of Object.keys(fields).sort()) {
    const rawSpec = fields[key];
    const spec =
      typeof rawSpec === "object" && rawSpec !== null
        ? (rawSpec as Record<string, unknown>)
        : null;
    const required = spec?.required === true;
    const declaredType = spec?.type;
    const label = cleanText(spec?.label, MAX_LABEL_LENGTH) ?? key;

    if (declaredType === "select") {
      const options = normalizeOptions(spec?.options);
      if (options) {
        schema.push({ key, label, required, type: "select", options });
        continue;
      }
    }

    const type =
      typeof declaredType === "string" && INPUT_TYPES.has(declaredType) && declaredType !== "select"
        ? (declaredType as "text" | "number" | "email" | "textarea")
        : "text";
    schema.push({ key, label, required, type });
  }
  return schema;
}

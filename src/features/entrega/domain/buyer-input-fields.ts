import { parseInputSchema } from "../../product-detail/lib/input-schema";

export type BuyerInputField = {
  label: string;
  value: string;
};

/** Fallback legible para claves conocidas cuando falta el `input_schema`. */
const KNOWN_FIELD_LABELS: Record<string, string> = {
  player_id: "ID de jugador",
  server: "Servidor",
  server_id: "Servidor",
};

const MAX_FIELDS = 20;
const MAX_LABEL = 40;
const MAX_VALUE = 2000;

/**
 * Filas `{label, value}` del `input_data` del comprador para la cola admin.
 * Usa la etiqueta del `input_schema` v1 del producto; si el schema no la define,
 * cae a una etiqueta conocida o al nombre del campo.
 */
export function mapBuyerInputFields(
  input: Record<string, unknown> | null,
  rawSchema: unknown,
): BuyerInputField[] {
  const parsedSchema = parseInputSchema(rawSchema ?? [], { allowNumber: true });
  const schemaLabels = new Map<string, string>();
  if (parsedSchema.ok) {
    for (const field of parsedSchema.fields) {
      schemaLabels.set(field.key, field.label);
    }
  }

  const fields: BuyerInputField[] = [];
  for (const [key, rawValue] of Object.entries(input ?? {})) {
    if (fields.length >= MAX_FIELDS) break;
    if (typeof rawValue !== "string") continue;
    const schemaLabel = schemaLabels.get(key)?.trim();
    const knownLabel = KNOWN_FIELD_LABELS[key];
    const rawLabel =
      schemaLabel && schemaLabel !== key ? schemaLabel : knownLabel ?? schemaLabel ?? key;
    const label = rawLabel.trim().slice(0, MAX_LABEL);
    const value = rawValue.trim().slice(0, MAX_VALUE);
    if (label && value) fields.push({ label, value });
  }
  return fields;
}

import type { InputSchemaFieldV1 } from "../../product-detail/lib/input-schema";

/**
 * Genera el `input_schema` v1 desde `additional_fields_required` del proveedor
 * (AC-VAL-4): **exactamente** las keys reales, con su `required`. El label por
 * defecto es la key — el label del proveedor no viaja al payload (§9.2) y no se
 * inventa texto: el admin lo edita si quiere.
 */
export function buildInputSchemaFromProviderFields(
  fields: Record<string, unknown> | null,
): InputSchemaFieldV1[] {
  if (!fields) return [];
  const schema: InputSchemaFieldV1[] = [];
  for (const key of Object.keys(fields).sort()) {
    const spec = fields[key];
    const required =
      typeof spec === "object" && spec !== null && (spec as { required?: unknown }).required === true;
    schema.push({ key, label: key, required, type: "text" });
  }
  return schema;
}

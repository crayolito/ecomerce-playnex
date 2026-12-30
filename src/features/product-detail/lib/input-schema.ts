import { z } from "zod";

/**
 * `products.input_schema` v1: campos que el comprador completa en el pedido
 * (a nivel producto; todas las variantes los heredan).
 * Misma validación en escritura (admin A3) y lectura (PDP): lo guardado que no cumpla
 * se trata como producto no vendible, nunca como "sin campos".
 */
const FIELD_KEY_RE = /^[a-z][a-z0-9_-]{0,39}$/;

export const INPUT_SCHEMA_MAX_FIELDS = 10;
export const INPUT_SCHEMA_MAX_OPTIONS = 100;
const OPTION_VALUE_MAX = 120;
const OPTION_LABEL_MAX = 120;

export const inputSchemaFieldOptionV1 = z.strictObject({
  value: z.string().trim().min(1).max(OPTION_VALUE_MAX),
  label: z.string().trim().min(1).max(OPTION_LABEL_MAX),
});

export type InputSchemaFieldOptionV1 = z.infer<typeof inputSchemaFieldOptionV1>;

export const inputSchemaFieldV1 = z
  .strictObject({
    key: z.string().regex(FIELD_KEY_RE),
    label: z.string().trim().min(1).max(80),
    required: z.boolean(),
    type: z.enum(["text", "number", "email", "textarea", "select"]).default("text"),
    placeholder: z.string().trim().max(120).optional(),
    // Options are only valid on select fields; the refine below enforces presence/uniqueness too.
    options: z.array(inputSchemaFieldOptionV1).min(1).max(INPUT_SCHEMA_MAX_OPTIONS).optional(),
  })
  .refine(
    (field) => {
      if (field.type !== "select") return field.options === undefined;
      if (!field.options || field.options.length === 0) return false;
      return new Set(field.options.map((option) => option.value)).size === field.options.length;
    },
    { message: "invalid options for field type" },
  );

export const inputSchemaV1 = z
  .array(inputSchemaFieldV1)
  .max(INPUT_SCHEMA_MAX_FIELDS)
  .refine((fields) => new Set(fields.map((field) => field.key)).size === fields.length, {
    message: "duplicate field key",
  });

export type InputSchemaFieldV1 = z.infer<typeof inputSchemaFieldV1>;

export type ParsedInputSchema =
  | { ok: true; fields: InputSchemaFieldV1[] }
  | { ok: false };

export type ParseInputSchemaOptions = {
  allowNumber?: boolean;
};

export function parseInputSchema(
  raw: unknown,
  options: ParseInputSchemaOptions = {},
): ParsedInputSchema {
  const parsed = inputSchemaV1.safeParse(raw);
  if (!parsed.success) return { ok: false };
  if (!options.allowNumber && parsed.data.some((field) => field.type === "number")) {
    return { ok: false };
  }
  return { ok: true, fields: parsed.data };
}

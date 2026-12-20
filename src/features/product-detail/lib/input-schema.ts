import { z } from "zod";

/**
 * `products.input_schema` v1: campos que el comprador completa en el pedido
 * (a nivel producto; todas las variantes los heredan).
 * Misma validación en escritura (admin A3) y lectura (PDP): lo guardado que no cumpla
 * se trata como producto no vendible, nunca como "sin campos".
 */
const FIELD_KEY_RE = /^[a-z][a-z0-9_-]{0,39}$/;

export const INPUT_SCHEMA_MAX_FIELDS = 10;

export const inputSchemaFieldV1 = z.strictObject({
  key: z.string().regex(FIELD_KEY_RE),
  label: z.string().trim().min(1).max(80),
  required: z.boolean(),
  type: z.enum(["text", "number", "email", "textarea"]).default("text"),
  placeholder: z.string().trim().max(120).optional(),
});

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

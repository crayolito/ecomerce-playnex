import { z } from "zod";
import { INPUT_DATA_INVALID } from "../../../lib/errors/codes";
import { BusinessError } from "../../../lib/errors/problem";
import { parseInputSchema } from "../../product-detail/lib/input-schema";

const DECIMAL_INPUT_RE = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/;

/**
 * Valida y normaliza el `input_data` del comprador contra el `input_schema` v1
 * de la variante. Se aplica a TODAS las variantes (proveedor, recompensa manual,
 * stock propio): un campo requerido faltante o inválido no debe llegar al
 * proveedor ni quedar guardado en el pedido.
 */
export function validateCheckoutInputData(
  inputData: unknown,
  rawSchema: unknown,
  options: { allowNumber?: boolean } = {},
): Record<string, unknown> {
  if (
    inputData === null ||
    typeof inputData !== "object" ||
    Array.isArray(inputData)
  ) {
    throw new BusinessError(INPUT_DATA_INVALID);
  }
  const current = inputData as Record<string, unknown>;
  const parsedSchema = parseInputSchema(rawSchema, {
    allowNumber: options.allowNumber === true,
  });
  if (!parsedSchema.ok) throw new BusinessError(INPUT_DATA_INVALID);

  const fields = new Map(parsedSchema.fields.map((field) => [field.key, field]));
  const normalized: Record<string, unknown> = {};
  const fieldErrors = new Map<string, string[]>();
  for (const field of parsedSchema.fields) {
    const rawValue = current[field.key];
    if (rawValue === undefined) {
      if (field.required) fieldErrors.set(field.key, [INPUT_DATA_INVALID]);
      continue;
    }
    if (typeof rawValue !== "string") {
      fieldErrors.set(field.key, [INPUT_DATA_INVALID]);
      continue;
    }

    const value = rawValue.trim();
    if (value === "") {
      if (field.required) fieldErrors.set(field.key, [INPUT_DATA_INVALID]);
      continue;
    }
    if (
      (field.type === "email" && !z.email().safeParse(value).success) ||
      (field.type === "number" &&
        (!DECIMAL_INPUT_RE.test(value) || !Number.isFinite(Number(value))))
    ) {
      fieldErrors.set(field.key, [INPUT_DATA_INVALID]);
      continue;
    }
    normalized[field.key] = value;
  }
  for (const key of Object.keys(current)) {
    if (!fields.has(key)) fieldErrors.set(key, [INPUT_DATA_INVALID]);
  }
  if (fieldErrors.size > 0) {
    throw new BusinessError(
      INPUT_DATA_INVALID,
      undefined,
      undefined,
      Object.fromEntries(fieldErrors),
    );
  }
  return normalized;
}

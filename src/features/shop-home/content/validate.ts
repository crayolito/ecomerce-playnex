import { HOME_LIMITS } from "../../../../data/home-editable";
import type { HomeContent } from "../../../../data/home-editable.types";
import { homeContentSchema } from "./schema";

export type HomeValidationError = {
  path: string;
  message: string;
};

export type HomeValidationResult =
  | { ok: true; value: HomeContent }
  | { ok: false; errors: HomeValidationError[] };

/**
 * Claves prohibidas a cualquier profundidad: el contenido del home nunca fija
 * importes (el precio es del resolver server-side).
 */
export const FORBIDDEN_PRICE_KEY_RE =
  /^(price|amount|precio|currency|moneda|importe|monto|cash|cost|discount|descuento)$/i;

const cheaperForbiddenKey = (key: string): boolean =>
  /price|amount|precio|currency|moneda|importe|monto|cash|cost|discount|descuento/i.test(
    key,
  );

function joinPath(base: string, key: string | number): string {
  if (typeof key === "number") return `${base}[${key}]`;
  return base.length === 0 ? key : `${base}.${key}`;
}

function scanForbidden(
  value: unknown,
  path: string,
  seen: WeakSet<object>,
  errors: HomeValidationError[],
): void {
  if (Array.isArray(value)) {
    if (seen.has(value)) return;
    seen.add(value);
    value.forEach((entry, index) =>
      scanForbidden(entry, joinPath(path, index), seen, errors),
    );
    return;
  }
  if (value !== null && typeof value === "object") {
    if (seen.has(value)) return;
    seen.add(value);
    for (const [key, child] of Object.entries(value)) {
      const childPath = joinPath(path, key);
      if (
        FORBIDDEN_PRICE_KEY_RE.test(key) ||
        cheaperForbiddenKey(key)
      ) {
        errors.push({
          path: childPath,
          message: "el contenido del home no puede fijar precios ni moneda",
        });
      }
      scanForbidden(child, childPath, seen, errors);
    }
  }
}

/** Orden fijo de las secciones del home: no se reordenan desde el editor. */
const SECTION_ORDER: Record<HomeContent["sections"][number]["type"], number> = {
  hero: 0,
  promotions: 1,
  why_us: 2,
  payments: 3,
};

function normalizeSectionOrder(
  sections: HomeContent["sections"],
): HomeContent["sections"] {
  return [...sections].sort(
    (a, b) => SECTION_ORDER[a.type] - SECTION_ORDER[b.type],
  );
}

/** Precheck de claves de precio/moneda antes de validar el schema. */
export function precheckForbiddenKeys(raw: unknown): HomeValidationError[] {
  const errors: HomeValidationError[] = [];
  scanForbidden(raw, "", new WeakSet<object>(), errors);
  return errors;
}

function formatZodPath(path: readonly PropertyKey[]): string {
  let result = "";
  for (const segment of path) {
    if (typeof segment === "number") result = `${result}[${segment}]`;
    else result = joinPath(result, String(segment));
  }
  return result;
}

/**
 * Valida el contrato completo: anti-precio, schema Zod estricto y tamaño UTF-8
 * máximo. No escribe nada: pura y compartible con el editor.
 */
export function validateHomeContent(raw: unknown): HomeValidationResult {
  const forbidden = precheckForbiddenKeys(raw);
  if (forbidden.length > 0) return { ok: false, errors: forbidden };

  let serialized: string;
  try {
    serialized = JSON.stringify(raw);
  } catch {
    return {
      ok: false,
      errors: [{ path: "", message: "el contenido no es JSON serializable" }],
    };
  }
  if (
    typeof serialized === "string" &&
    Buffer.byteLength(serialized, "utf8") > HOME_LIMITS.maxContentBytes
  ) {
    return {
      ok: false,
      errors: [
        {
          path: "",
          message: `el contenido supera el máximo de ${HOME_LIMITS.maxContentBytes} bytes UTF-8`,
        },
      ],
    };
  }

  const parsed = homeContentSchema.safeParse(raw);
  if (!parsed.success) {
    return {
      ok: false,
      errors: parsed.error.issues.map((issue) => ({
        path: formatZodPath(issue.path),
        message: issue.message,
      })),
    };
  }

  return {
    ok: true,
    value: {
      ...parsed.data,
      sections: normalizeSectionOrder(parsed.data.sections),
    },
  };
}

import { z } from "zod";
import {
  HOME_LIMITS,
  isAllowedAssetPath,
} from "../../../../data/home-editable";
import type { ImageSource } from "../../../../data/home-editable.types";
import {
  COVER_PLACEHOLDER,
  resolveCover,
} from "../../category-listing/lib/cover-url";

export const CLOUDINARY_PUBLIC_ID_RE = /^[A-Za-z0-9][A-Za-z0-9/_-]{0,199}$/;
export const EXTERNAL_IMAGE_URL_MESSAGE =
  "URL inválida: debe ser https absoluta, sin usuario/contraseña, sin # y sin //";

export type ImageValidationSuccess<T> = { ok: true; value: T };
export type ImageValidationFailure = { ok: false; error: string };
export type ImageValidationResult<T> =
  | ImageValidationSuccess<T>
  | ImageValidationFailure;

/** URL https absoluta, sin userinfo, sin `#` y sin prefijo protocol-relative. */
export function isSafeHttpsUrl(value: unknown): value is string {
  if (typeof value !== "string") return false;
  if (value.length === 0 || value.length > HOME_LIMITS.maxUrl) return false;
  if (/\s/.test(value)) return false;
  if (value.startsWith("//") || value.includes("#")) return false;
  if (/^(javascript|data|vbscript|file):/i.test(value)) return false;
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    return false;
  }
  if (parsed.protocol !== "https:") return false;
  if (parsed.username !== "" || parsed.password !== "") return false;
  if (!parsed.hostname) return false;
  return true;
}

export function isSafePublicId(value: unknown): value is string {
  if (typeof value !== "string") return false;
  if (!CLOUDINARY_PUBLIC_ID_RE.test(value)) return false;
  if (value.includes("..") || value.includes("//")) return false;
  if (value.startsWith("/") || value.endsWith("/")) return false;
  return value.split("/").every((segment) => segment.length > 0);
}

export function validateExternalImageUrl(
  value: unknown,
): ImageValidationResult<string> {
  if (!isSafeHttpsUrl(value)) {
    return { ok: false, error: EXTERNAL_IMAGE_URL_MESSAGE };
  }
  return { ok: true, value };
}

export function validatePublicId(
  value: unknown,
): ImageValidationResult<string> {
  if (!isSafePublicId(value)) {
    return {
      ok: false,
      error:
        "publicId inválido: segmentos [A-Za-z0-9_-] separados por /, sin .. ni //",
    };
  }
  return { ok: true, value };
}

export function validateAssetPath(
  value: unknown,
): ImageValidationResult<string> {
  if (typeof value !== "string" || !isAllowedAssetPath(value)) {
    return {
      ok: false,
      error: "asset fuera de la allowlist (/brand/logo.jpeg, /placeholders/*.svg)",
    };
  }
  return { ok: true, value };
}

const imageDimension = z
  .number()
  .int()
  .min(HOME_LIMITS.minImageDimension)
  .max(HOME_LIMITS.maxImageDimension);

export const imageSourceSchema = z.discriminatedUnion("kind", [
  z.strictObject({
    kind: z.literal("asset"),
    path: z
      .string()
      .max(HOME_LIMITS.maxUrl)
      .refine(isAllowedAssetPath, {
        message: "asset fuera de la allowlist (/brand/logo.jpeg, /placeholders/*.svg)",
      }),
  }),
  z.strictObject({
    kind: z.literal("cloudinary"),
    publicId: z
      .string()
      .refine(isSafePublicId, { message: "publicId inválido" }),
    version: z.number().int().min(1).nullable(),
    format: z.enum(["jpg", "png", "webp"]),
    width: imageDimension,
    height: imageDimension,
  }),
  z.strictObject({
    kind: z.literal("external"),
    url: z
      .string()
      .max(HOME_LIMITS.maxUrl)
      .refine(isSafeHttpsUrl, { message: EXTERNAL_IMAGE_URL_MESSAGE }),
    width: imageDimension,
    height: imageDimension,
  }),
]);

export type ImageSourceValidationError = { path: string; message: string };

export type ValidateImageSourceResult =
  | { ok: true; value: ImageSource }
  | { ok: false; errors: ImageSourceValidationError[] };

/**
 * Valida forma (allowlist de assets, public_id seguro, URL https, límites de
 * dimensiones) y, si se pasa `alt`, su presencia/longitud (AC-HE-05/29).
 */
export function validateImageSource(
  value: unknown,
  alt?: unknown,
): ValidateImageSourceResult {
  const errors: ImageSourceValidationError[] = [];
  const parsed = imageSourceSchema.safeParse(value);
  if (!parsed.success) {
    for (const issue of parsed.error.issues) {
      errors.push({
        path: issue.path.join("."),
        message: issue.message,
      });
    }
  }
  if (alt !== undefined) {
    if (typeof alt !== "string") {
      errors.push({ path: "alt", message: "alt obligatorio" });
    } else if (alt.trim().length === 0) {
      errors.push({ path: "alt", message: "alt no puede estar vacío" });
    } else if (alt.length > HOME_LIMITS.maxAlt) {
      errors.push({
        path: "alt",
        message: `alt supera ${HOME_LIMITS.maxAlt} caracteres`,
      });
    } else if (alt !== alt.trim()) {
      errors.push({
        path: "alt",
        message: "alt no puede tener espacios al inicio o al final",
      });
    }
  }
  if (errors.length > 0 || !parsed.success) {
    return { ok: false, errors };
  }
  return { ok: true, value: parsed.data };
}

/**
 * Dimensiones intrínsecas de los assets locales permitidos (leídas de los
 * archivos reales de `/public`). `width`/`height` no se persisten para
 * `kind:"asset"`; se resuelven acá para evitar CLS.
 */
const ASSET_DIMENSIONS: Readonly<
  Record<string, { width: number; height: number }>
> = {
  "/brand/logo.jpeg": { width: 1254, height: 1254 },
};

function assetDimensions(path: string): { width: number; height: number } {
  const known = ASSET_DIMENSIONS[path];
  if (known) return known;
  const name = path.split("/").pop() ?? "";
  if (name.startsWith("slide-")) return { width: 1200, height: 480 };
  if (name.startsWith("pay-")) return { width: 96, height: 40 };
  if (name === "qr-payment.svg") return { width: 240, height: 240 };
  return { width: 400, height: 300 };
}

export type ResolvedImage = {
  src: string;
  width: number;
  height: number;
  alt: string;
};

export type ResolveImageSourceOptions = {
  alt: string;
  cloudName?: string;
  fallback?: { src: string; width: number; height: number };
};

function fallbackImage(
  alt: string,
  fallback?: { src: string; width: number; height: number },
): ResolvedImage {
  return {
    src: fallback?.src ?? COVER_PLACEHOLDER.src,
    width: fallback?.width ?? COVER_PLACEHOLDER.width,
    height: fallback?.height ?? COVER_PLACEHOLDER.height,
    alt,
  };
}

function validDimension(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    value >= HOME_LIMITS.minImageDimension &&
    value <= HOME_LIMITS.maxImageDimension
  );
}

/**
 * Resuelve una `ImageSource` a URL y dimensiones renderizables. Ante cualquier
 * valor inválido o ausencia de `CLOUDINARY_CLOUD_NAME` devuelve el fallback
 * local (nunca lanza ni inventa un host).
 */
export function resolveImageSource(
  source: ImageSource,
  options: ResolveImageSourceOptions,
): ResolvedImage {
  const { alt, fallback } = options;
  switch (source.kind) {
    case "asset": {
      const validated = validateAssetPath(source.path);
      if (!validated.ok) return fallbackImage(alt, fallback);
      const dimensions = assetDimensions(validated.value);
      return {
        src: validated.value,
        width: dimensions.width,
        height: dimensions.height,
        alt,
      };
    }
    case "cloudinary": {
      const publicId = validatePublicId(source.publicId);
      if (!publicId.ok) return fallbackImage(alt, fallback);
      if (!validDimension(source.width) || !validDimension(source.height)) {
        return fallbackImage(alt, fallback);
      }
      const cloudName =
        options.cloudName ?? process.env.CLOUDINARY_CLOUD_NAME;
      const row = {
        public_id: publicId.value,
        version: source.version,
        width: source.width,
        height: source.height,
      };
      const resolved = resolveCover(row, cloudName, {
        width: fallback?.width ?? COVER_PLACEHOLDER.width,
        height: fallback?.height ?? COVER_PLACEHOLDER.height,
      });
      if (resolved.src === COVER_PLACEHOLDER.src) {
        return fallbackImage(alt, fallback);
      }
      return {
        src: resolved.src,
        width: resolved.width,
        height: resolved.height,
        alt,
      };
    }
    case "external": {
      const url = validateExternalImageUrl(source.url);
      if (!url.ok) return fallbackImage(alt, fallback);
      if (!validDimension(source.width) || !validDimension(source.height)) {
        return fallbackImage(alt, fallback);
      }
      return {
        src: url.value,
        width: source.width,
        height: source.height,
        alt,
      };
    }
  }
}

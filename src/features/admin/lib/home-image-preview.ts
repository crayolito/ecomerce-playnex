import type { ImageSource } from "../../../../data/home-editable.types";
import {
  isSafeHttpsUrl,
  isSafePublicId,
} from "../../shop-home/lib/image-source";

export const HOME_IMAGE_FALLBACK_SRC = "/placeholders/slide-gift.svg";
export const HOME_LOGO_FALLBACK_SRC = "/brand/logo.jpeg";

const CLOUDINARY_FORMATS = new Set(["jpg", "png", "webp"]);

/**
 * URL segura para la vista previa del editor del Home. Devuelve null si el
 * valor no es renderizable (URL inválida, Cloudinary incompleto, etc.) para
 * que la UI muestre el fallback local en vez de romper el render.
 */
export function safeHomeImagePreviewSrc(
  value: ImageSource | null,
  cloudName: string | null,
): string | null {
  if (!value) return null;
  if (value.kind === "asset") {
    return typeof value.path === "string" && value.path.startsWith("/") && !/\s/.test(value.path)
      ? value.path
      : null;
  }
  if (value.kind === "external") {
    return isSafeHttpsUrl(value.url) ? value.url : null;
  }
  if (typeof cloudName !== "string" || cloudName.trim() === "") return null;
  if (!isSafePublicId(value.publicId)) return null;
  if (!CLOUDINARY_FORMATS.has(value.format)) return null;
  const version = typeof value.version === "number" && Number.isInteger(value.version) && value.version > 0
    ? `v${value.version}/`
    : "";
  return `https://res.cloudinary.com/${cloudName}/image/upload/${version}${value.publicId}.${value.format}`;
}

/** Valida y normaliza una URL https pegada en el editor antes de pedir dimensiones. */
export function normalizeExternalImageUrl(raw: string): string | null {
  const trimmed = raw.trim();
  if (!isSafeHttpsUrl(trimmed)) return null;
  return trimmed;
}

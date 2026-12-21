const CLOUD_NAME_RE = /^[a-z0-9_-]+$/i;

/** Imagen genérica de marca ya servida desde /public cuando el producto no tiene portada utilizable. */
export const COVER_PLACEHOLDER = {
  src: "/brand/logo.jpeg",
  width: 400,
  height: 300,
} as const;

export type CoverRow = {
  public_id: string | null;
  version: number | null;
  width: number | null;
  height: number | null;
};

export type ResolvedCover = { src: string; width: number; height: number };

/**
 * `product_images.public_id` es el id de Cloudinary, no la URL. Sin cloud name válido no se inventa
 * un host: se devuelve null y el llamador usa el placeholder.
 */
export function buildCoverUrl(
  cloudName: string | undefined,
  publicId: string,
  version: number | null,
): string | null {
  if (!cloudName || !CLOUD_NAME_RE.test(cloudName)) return null;
  const path = publicId.split("/").map(encodeURIComponent).join("/");
  const versionSegment = version !== null ? `v${version}/` : "";
  return `https://res.cloudinary.com/${cloudName}/image/upload/f_auto,q_auto/${versionSegment}${path}`;
}

export function resolveCover(
  row: CoverRow,
  cloudName: string | undefined,
  fallbackSize: { width: number; height: number },
): ResolvedCover {
  const url = row.public_id ? buildCoverUrl(cloudName, row.public_id, row.version) : null;
  if (!url) return { ...COVER_PLACEHOLDER };
  return {
    src: url,
    width: row.width ?? fallbackSize.width,
    height: row.height ?? fallbackSize.height,
  };
}

export type ProductCoverRow = CoverRow & {
  category_image_url?: string | null;
};

/** URL de imagen de categoría utilizable: https absoluta, sin espacios ni userinfo. */
export function usableCategoryImageUrl(value: string | null | undefined): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (trimmed === "" || /\s/.test(trimmed)) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "https:" || !parsed.hostname) return null;
    if (parsed.username !== "" || parsed.password !== "") return null;
    return trimmed;
  } catch {
    return null;
  }
}

/** Portada de categoría si existe; `null` si no hay URL utilizable. */
export function resolveCategoryImage(
  imageUrl: string | null | undefined,
  fallbackSize: { width: number; height: number },
): ResolvedCover | null {
  const usable = usableCategoryImageUrl(imageUrl);
  if (!usable) return null;
  return { src: usable, width: fallbackSize.width, height: fallbackSize.height };
}

/**
 * Imagen principal del producto: primero su imagen propia (`product_images`, cover
 * resuelta con `buildCoverUrl`); si no tiene o falta el cloud name, cae a la portada
 * de categoría (`categories.image_url`); si ninguna sirve, placeholder.
 */
export function resolveProductCover(
  row: ProductCoverRow,
  cloudName: string | undefined,
  fallbackSize: { width: number; height: number },
): ResolvedCover {
  if (row.public_id) {
    const ownUrl = buildCoverUrl(cloudName, row.public_id, row.version);
    if (ownUrl) {
      return {
        src: ownUrl,
        width: row.width ?? fallbackSize.width,
        height: row.height ?? fallbackSize.height,
      };
    }
  }
  const categoryCover = resolveCategoryImage(row.category_image_url, fallbackSize);
  if (categoryCover) return categoryCover;
  return { ...COVER_PLACEHOLDER };
}

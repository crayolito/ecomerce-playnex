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

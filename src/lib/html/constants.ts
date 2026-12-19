/**
 * Límites y allowlist de slugs/medios de contenido HTML (paginas-html D7/D9/D14).
 * Módulo isomorfo: sin `server-only` ni `next/cache` para que UI y servidor
 * compartan las mismas constantes.
 */
export const PAGE_HTML_MAX_BYTES = 131_072;
export const PRODUCT_DESCRIPTION_HTML_MAX_BYTES = 20_480;
export const PAGE_TITLE_MAX_LENGTH = 200;
export const PAGE_SLUG_MAX_LENGTH = 80;
export const MAX_STYLE_LENGTH = 1_000;

export const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export const RESERVED_SLUGS: ReadonlySet<string> = new Set([
  "admin",
  "api",
  "_next",
  "brand",
  "michis",
  "placeholders",
  "carrito",
  "catalogo",
  "categoria",
  "categorias",
  "checkout",
  "cuenta",
  "login",
  "register",
  "recuperar-contrasena",
  "verificar-correo",
  "pedido",
  "productos",
  "soporte",
  "home",
  "favicon.ico",
  "robots.txt",
  "sitemap.xml",
  "manifest.webmanifest",
  "icon",
  "apple-icon",
  "opengraph-image",
  "twitter-image",
]);

export function isReservedSlug(slug: string): boolean {
  return RESERVED_SLUGS.has(slug);
}

export const LEGAL_PAGE_SLUGS = ["terminos", "privacidad"] as const;
export type LegalPageSlugValue = (typeof LEGAL_PAGE_SLUGS)[number];

export const LEGAL_LINK_LABELS: Record<LegalPageSlugValue, "Términos" | "Privacidad"> = {
  terminos: "Términos",
  privacidad: "Privacidad",
};

export const CLOUDINARY_IMAGE_MAX_BYTES = 5_242_880;
export const CLOUDINARY_CONTENT_FORMATS = "jpg,jpeg,png,webp,avif";
export const CLOUDINARY_HOME_FORMATS = "jpg,jpeg,png,webp";
export const CLOUDINARY_PRODUCT_FORMATS = "jpg,jpeg,png,webp,avif";

/**
 * Tags y TTL de caché para páginas de contenido (paginas-html D16/§2.4).
 * Módulo isomorfo: sin `server-only` ni `next/cache`.
 */
export const CONTENT_PAGES_TAG = "content-pages";
export const CONTENT_CACHE_TTL_SECONDS = 300;

export function contentPageTag(slug: string): string {
  return `content-page:${slug}`;
}

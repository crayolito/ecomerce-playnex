/** Allowlist de href para chrome: rutas internas relativas o HTTPS externo. */
export function safePublicHref(href: string | null | undefined): string | null {
  if (!href) return null;
  if (href.startsWith("/") && !href.startsWith("//")) return href;
  try {
    const parsed = new URL(href);
    return parsed.protocol === "https:" ? href : null;
  } catch {
    return null;
  }
}

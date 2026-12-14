import { PAGE_SLUG_MAX_LENGTH } from "../../../lib/html/constants";

/**
 * Genera un slug sugerido en el cliente desde el título (U-16).
 * El servidor NO normaliza: valida el slug tal cual lo recibe.
 */
export function slugifyTitle(title: string, maxLength: number = PAGE_SLUG_MAX_LENGTH): string {
  return title
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, maxLength)
    .replace(/-+$/g, "");
}

import { CATEGORY_ICON_IDS } from "../../../../data/home-editable";
import type { CategoryIconId } from "../../../../data/shop-home.types";

const CATEGORY_ICON_SET: ReadonlySet<string> = new Set(CATEGORY_ICON_IDS);

/** Normaliza el ícono guardado en BD; si es desconocido devuelve null para aplicar fallback. */
export function categoryIconFromDb(value: unknown): CategoryIconId | null {
  if (typeof value !== "string") return null;
  return CATEGORY_ICON_SET.has(value) ? (value as CategoryIconId) : null;
}

/** Fallback legado por slug/nombre cuando la categoría aún no tiene un ícono válido. */
export function categoryIconForSlug(slug: string, label = ""): CategoryIconId {
  const key = `${slug} ${label}`.toLowerCase();
  if (key.includes("gift") || key.includes("tarjeta") || key.includes("card")) return "gift";
  if (key.includes("stream") || key.includes("movie") || key.includes("cine")) return "stream";
  if (key.includes("top") || key.includes("recarga") || key.includes("mobile")) return "phone";
  if (key.includes("music") || key.includes("música")) return "music";
  if (key.includes("wallet") || key.includes("billetera")) return "wallet";
  if (key.includes("software") || key.includes("app")) return "software";
  if (key.includes("game") || key.includes("gaming")) return "game";
  return "gift";
}

import type {
  CategoryIconId,
  FooterSocialNetwork,
  HomeSection,
} from "../../../../data/home-editable.types";

export const SECTION_LABELS: Record<HomeSection["type"], string> = {
  hero: "Carrusel (hero)",
  promotions: "Ofertas destacadas",
  why_us: "Por qué elegirnos",
  payments: "Métodos de pago",
};

export const SECTION_DESCRIPTIONS: Record<HomeSection["type"], string> = {
  hero: "Carrusel principal, slides, imágenes y destinos.",
  promotions: "Productos destacados con su cinta opcional.",
  why_us: "Ventajas que se muestran debajo de las ofertas.",
  payments: "Etiqueta de los métodos de pago visibles.",
};

export const CATEGORY_ICON_LABELS: Record<CategoryIconId, string> = {
  gift: "Tarjeta de regalo",
  game: "Gaming",
  phone: "Recarga móvil",
  stream: "Streaming",
  movie: "Películas y series",
  music: "Música",
  wallet: "Billetera virtual",
  software: "Software y apps",
  shield: "Seguridad",
  license: "Licencias",
  cloud: "Almacenamiento",
  ticket: "Entradas y eventos",
  book: "Cursos y libros",
  support: "Soporte",
};

export const SOCIAL_NETWORK_LABELS: Record<FooterSocialNetwork, string> = {
  instagram: "Instagram",
  x: "X",
  youtube: "YouTube",
  facebook: "Facebook",
  tiktok: "TikTok",
};

export const VERSION_STATUS_LABELS: Record<string, string> = {
  draft: "Borrador",
  published: "Publicado",
  archived: "Archivado",
};

export const CHANGE_KIND_LABELS: Record<string, string> = {
  save: "Guardado",
  publish: "Publicación",
  restore: "Restauración",
};

export const LAST_EDITOR_ACTION_LABELS: Record<string, string> = {
  "home.draft_save": "Borrador guardado",
  "home.publish": "Publicación",
  "home.restore": "Restauración",
  "home.promo_toggle": "Oferta del home",
};

export function formatAdminDate(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString("es-BO", { dateStyle: "short", timeStyle: "short" });
}

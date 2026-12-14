import { defaultTitleForCode } from "@/lib/errors/codes";
import type {
  FontKey,
  ThemeColorKey,
  ThemeDefinition,
} from "@/lib/theme/tokens";

export type ThemeColorRoleCopy = {
  label: string;
  description: string;
};

export const THEME_COLOR_ROLE_COPY: Record<ThemeColorKey, ThemeColorRoleCopy> = {
  brand: {
    label: "Marca",
    description: "Fondo de selección, badges de marca y acentos.",
  },
  bg: {
    label: "Fondo",
    description: "Fondo base de las páginas del sitio.",
  },
  surface: {
    label: "Superficie",
    description: "Tarjetas, paneles y campos sobre el fondo.",
  },
  text: {
    label: "Texto",
    description: "Texto principal y contenido de botones sobre el color de acción.",
  },
  muted: {
    label: "Texto secundario",
    description: "Ayudas, metadatos y texto atenuado.",
  },
  action: {
    label: "Acción (relleno)",
    description: "Fondo de botones primarios y controles de acción.",
  },
  success: {
    label: "Éxito",
    description: "Mensajes y estados positivos.",
  },
  warning: {
    label: "Advertencia",
    description: "Avisos preventivos y estados que requieren atención.",
  },
  danger: {
    label: "Peligro",
    description: "Errores y acciones destructivas.",
  },
};

export const THEME_FONT_COPY: Record<FontKey, { label: string; description: string }> = {
  sora: {
    label: "Sora",
    description: "Fuente predeterminada y precargada.",
  },
  inter: {
    label: "Inter",
    description: "Alternativa auto-alojada sin precarga.",
  },
  manrope: {
    label: "Manrope",
    description: "Alternativa auto-alojada sin precarga.",
  },
};

export const THEME_CHANGE_KIND_LABELS: Record<
  "publish" | "restore" | "reset",
  string
> = {
  publish: "Publicación",
  restore: "Restauración",
  reset: "Restablecimiento",
};

export type ThemeActionError = {
  code: string;
  correlationId: string;
  retryAfterSec?: number;
};

export function themeActionErrorLine(error: ThemeActionError): string {
  const line = `${error.code}: ${defaultTitleForCode(error.code)} · ref. ${error.correlationId}`;
  return error.retryAfterSec === undefined
    ? line
    : `${line}. Reintentá en ${error.retryAfterSec} s.`;
}

export type AdminThemeReadState = {
  theme: ThemeDefinition | null;
  source: "custom" | "default";
  version: number;
  isActive: boolean;
};

export type AdminThemeVersionRecord = {
  version: number;
  changeKind: "publish" | "restore" | "reset";
  createdAt: string;
  actor: { id: string; fullName: string | null } | null;
  restoredFromVersion: number | null;
};

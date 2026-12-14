/**
 * Paleta del correo: fondo claro + acentos de marca del sitio.
 * Los tokens de `globals.css` son de UI oscura; acá solo se reusan los hex de
 * acento para que el HTML del correo tenga una única fuente de color.
 */
export const emailBrand = {
  pageBg: "#F4F7FB",
  cardBg: "#FFFFFF",
  text: "#0B0F19",
  muted: "#3D4A5C",
  action: "#2563EB",
  actionText: "#FFFFFF",
  border: "#E2E8F0",
  fontFamily:
    'system-ui, -apple-system, "Segoe UI", Roboto, Helvetica, Arial, sans-serif',
} as const;

/**
 * Paleta del correo: fondo claro + acentos de marca del sitio.
 * Los tokens de globals.css son de UI oscura; acá solo se reusan los hex de acento.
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

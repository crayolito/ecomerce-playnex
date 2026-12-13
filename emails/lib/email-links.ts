const FALLBACK_APP_URL = "http://localhost:3000";

/** Base pública de la app (logo y links absolutos en el correo). */
export function getAppUrl(): string {
  const raw = process.env.NEXT_PUBLIC_APP_URL?.trim();
  if (!raw) return FALLBACK_APP_URL;
  return raw.replace(/\/$/, "");
}

export function getLogoUrl(): string {
  return `${getAppUrl()}/brand/logo.jpeg`;
}

export function getOrdersUrl(): string {
  return `${getAppUrl()}/cuenta/ordenes`;
}

/**
 * Centro de ayuda del correo. El contacto real (email/WhatsApp) sale de
 * `store_settings` en el envío productivo; la preview nunca usa placeholders.
 */
export function getSupportUrl(): string {
  return `${getAppUrl()}/soporte`;
}

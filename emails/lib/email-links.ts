import { getAppUrl } from "../../src/lib/email/app-url";

/**
 * Base de los links absolutos de los previews. La resolución (y su fallback de
 * desarrollo documentado) vive en `src/lib/email/app-url.ts`: acá no se duplica
 * ni se declara un `localhost` propio.
 */
export { getAppUrl };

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

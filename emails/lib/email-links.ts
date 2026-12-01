import {
  buildWhatsAppHref,
  WHATSAPP_PHONE_NUMBER,
} from "../../data/support";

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

/** Mismo mensaje de pedido que OrderActions en la confirmación. */
export function getOrderSupportWhatsAppHref(orderNumero: string): string {
  return buildWhatsAppHref(
    WHATSAPP_PHONE_NUMBER,
    `Hola Playnex, necesito ayuda con mi pedido #${orderNumero}`,
  );
}

/**
 * Resuelve un href del footer mock a URL usable en correo.
 * No inventa rutas: `#` se deja; paths relativos se anclan al APP_URL.
 */
export function resolvePublicHref(href: string): string {
  if (href.startsWith("http://") || href.startsWith("https://")) {
    return href;
  }
  if (href === "#" || href.startsWith("#")) {
    return href;
  }
  const path = href.startsWith("/") ? href : `/${href}`;
  return `${getAppUrl()}${path}`;
}

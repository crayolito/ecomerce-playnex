import type { SupportContact } from "../../entrega/data/settings";

export type SupportChannels = {
  whatsappHref: string | null;
  emailHref: string | null;
};

/**
 * Canales reales de soporte a partir de `store_settings` (specs/admin-soporte
 * §5.3 / AC-A4-01). Puro: `NULL` o vacío ⇒ canal oculto, nunca se inventa URL.
 */
export function buildSupportChannels(contact: SupportContact): SupportChannels {
  const digits = contact.whatsapp?.replace(/\D/g, "") ?? "";
  const email = contact.email?.trim() ?? "";
  return {
    whatsappHref: digits.length > 0 ? `https://wa.me/${digits}` : null,
    emailHref: email.length > 0 ? `mailto:${email}` : null,
  };
}

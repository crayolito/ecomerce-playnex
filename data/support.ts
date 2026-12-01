import type { SupportMocks } from "./support.types";

/**
 * Número de WhatsApp (internacional, sin + ni espacios).
 * Reemplazá solo este valor — ej. "584121234567".
 */
export const WHATSAPP_PHONE_NUMBER = "TU_NUMERO";

/**
 * Mensaje predeterminado del deep link de WhatsApp.
 * Reemplazá solo este texto si querés otro copy de apertura.
 */
export const WHATSAPP_PREFILL_MESSAGE =
  "Hola Playnex, necesito ayuda en alguna app o tengo una duda";

/** Correo de soporte — única fuente para UI pública y panel de cuenta. */
export const SUPPORT_EMAIL = "soporte@playnexstore.example";

/** Horario de atención mostrado en canales de ayuda. */
export const SUPPORT_HOURS = "Lun–Sáb · 09:00–20:00 (hora Bolivia)";

export function buildWhatsAppHref(
  phone: string = WHATSAPP_PHONE_NUMBER,
  message: string = WHATSAPP_PREFILL_MESSAGE,
): string {
  return `https://wa.me/${phone}?text=${encodeURIComponent(message)}`;
}

export const supportMocks: SupportMocks = {
  copy: {
    eyebrow: "Centro de ayuda",
    titleBefore: "¿Necesitas ",
    titleAccentWord: "ayuda?",
    titleAfter: "",
    subtitle:
      "Elegí el canal que te quede más cómodo. Te orientamos con pedidos, códigos y dudas de la tienda.",
    trustTitle: "Comprá con tranquilidad",
    trustSubtitle:
      "Protección en el pago, entrega digital ágil y alguien al otro lado cuando algo falla.",
  },
  channels: [
    {
      id: "whatsapp",
      icon: "whatsapp",
      tag: "Respuesta inmediata",
      title: "WhatsApp",
      description:
        "Escribinos y te respondemos por el canal que ya usás todos los días.",
      buttonLabel: "Escribir por WhatsApp",
      variant: "external-link",
      href: buildWhatsAppHref(),
    },
    {
      id: "live-chat",
      icon: "chat",
      tag: "Desde la tienda",
      title: "Chat en vivo",
      description:
        "Abrí una conversación sin salir de PlayNexStore. Ideal si ya estás en un pedido.",
      buttonLabel: "Abrir chat",
      variant: "action",
    },
  ],
  trustFeatures: [
    {
      id: "trust-protected",
      title: "Transacciones protegidas",
      description:
        "Cada compra pasa por controles de la tienda antes de liberar el código.",
      icon: "shield",
    },
    {
      id: "trust-fast",
      title: "Entregas digitales rápidas",
      description:
        "Recibís el producto en minutos cuando el stock y el pago están OK.",
      icon: "stream",
    },
    {
      id: "trust-support",
      title: "Soporte cuando lo necesitás",
      description:
        "Canales oficiales listos para destrabar un código o una recarga.",
      icon: "phone",
    },
  ],
};

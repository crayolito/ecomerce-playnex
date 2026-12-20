import type { SupportMocks } from "./support.types";

/**
 * Copy de la página de soporte. Los canales NO viven acá: se construyen en cada
 * request desde `store_settings` vía `getSupportContact` + `buildSupportChannels`.
 */
export const supportMocks: SupportMocks = {
  copy: {
    eyebrow: "Centro de ayuda",
    titleBefore: "¿Necesitas ",
    titleAccentWord: "ayuda?",
    titleAfter: "",
    subtitle:
      "Elige el canal que te quede más cómodo. Te orientamos con pedidos, códigos y dudas de la tienda.",
    trustTitle: "Compra con tranquilidad",
    trustSubtitle:
      "Protección en el pago, entrega digital ágil y alguien al otro lado cuando algo falla.",
  },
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
        "Recibes el producto en minutos cuando el stock y el pago están OK.",
      icon: "stream",
    },
    {
      id: "trust-support",
      title: "Soporte cuando lo necesitas",
      description:
        "Canales oficiales listos para destrabar un código o una recarga.",
      icon: "phone",
    },
  ],
};

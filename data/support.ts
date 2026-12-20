import type { SupportMocks } from "./support.types";

/**
 * Copy de la página de soporte. Los canales NO viven acá: se construyen en cada
 * request desde `store_settings` vía `getSupportContact` + `buildSupportChannels`.
 */
export const supportMocks: SupportMocks = {
  copy: {
    title: "¿Necesitas ayuda?",
    subtitle:
      "Elige el canal que te quede más cómodo. Te orientamos con pedidos, códigos y dudas de la tienda.",
  },
};

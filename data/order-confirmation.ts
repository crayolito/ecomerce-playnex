import type { OrderConfirmationMocks } from "./order-confirmation.types";

/**
 * Fuente única de mocks para la página de confirmación de pedido.
 * - pnx-1001: 1 producto automático
 * - pnx-1002: 3 productos automáticos
 * - pnx-1003: mixto (2 automáticos + 1 manual)
 * - pnx-2001: 1 producto manual (preview del correo de entrega manual)
 */
export const orderConfirmationMocks: OrderConfirmationMocks = {
  usageTips: [
    "No compartas tus credenciales con terceros. Son de uso personal.",
    "No cambies el correo, la contraseña ni los datos del perfil que te asignamos.",
    "Si la cuenta es compartida, usá solo el perfil indicado y respetá las reglas de uso.",
    "Ante cualquier problema, contactá soporte antes de modificar la cuenta.",
  ],
  ordersById: {
    "pnx-1001": {
      id: "pnx-1001",
      numero: "PNX-1001",
      status: "pagado_automatico",
      purchasedAt: "2026-12-01",
      paymentMethod: "Billetera",
      currency: "BOB",
      totalCents: 5000,
      items: [
        {
          id: "item-stream-1",
          productName: "Suscripción Streaming",
          logoUrl: "/placeholders/product-stream.svg",
          accessTypeLabel: "Acceso: Correo y contraseña",
          delivery: "automatico",
          credentials: [
            { label: "Usuario", value: "playnex.stream.demo" },
            { label: "Contraseña", value: "StR3am-Demo-2026" },
            { label: "Perfil", value: "Perfil 2" },
            { label: "Fecha de corte", value: "2027-01-01" },
          ],
        },
      ],
    },
    "pnx-1002": {
      id: "pnx-1002",
      numero: "PNX-1002",
      status: "pagado_automatico",
      purchasedAt: "2026-12-01",
      paymentMethod: "Pago QR",
      currency: "BOB",
      totalCents: 8500,
      items: [
        {
          id: "item-stream-plus",
          productName: "Streaming Plus",
          logoUrl: "/placeholders/product-stream.svg",
          accessTypeLabel: "Acceso: Correo y contraseña",
          delivery: "automatico",
          credentials: [
            { label: "Correo", value: "plus.demo@playnex.store" },
            { label: "Contraseña", value: "PlUs-Acceso-99" },
            { label: "Perfil", value: "Perfil Principal" },
          ],
        },
        {
          id: "item-gift-25",
          productName: "Gift Card Digital",
          logoUrl: "/placeholders/product-gift.svg",
          accessTypeLabel: "Cuenta completa",
          delivery: "automatico",
          credentials: [
            { label: "Usuario", value: "gift.demo.user" },
            { label: "Contraseña", value: "G1ft-Demo-Key" },
            { label: "Correo", value: "gift.demo@playnex.store" },
          ],
        },
        {
          id: "item-license",
          productName: "Licencia Soft Privacidad",
          logoUrl: "/placeholders/product-shield.svg",
          accessTypeLabel: "Licencia",
          delivery: "automatico",
          credentials: [
            {
              label: "Licencia",
              value: "PNS-SOFT-PRIV-4F8A-92C1-EE70",
            },
          ],
        },
      ],
    },
    "pnx-1003": {
      id: "pnx-1003",
      numero: "PNX-1003",
      status: "pagado_automatico",
      purchasedAt: "2026-11-30",
      paymentMethod: "Transferencia",
      currency: "BOB",
      totalCents: 7200,
      items: [
        {
          id: "item-music",
          productName: "Plan Música Digital",
          logoUrl: "/placeholders/product-wallet.svg",
          accessTypeLabel: "Acceso: Correo y contraseña",
          delivery: "automatico",
          credentials: [
            { label: "Correo", value: "musica.demo@playnex.store" },
            { label: "Contraseña", value: "Mu51c-Demo!" },
            { label: "Perfil", value: "Perfil 1" },
            { label: "Fecha de corte", value: "2026-12-30" },
          ],
        },
        {
          id: "item-games",
          productName: "Gift Card Juegos",
          logoUrl: "/placeholders/product-game.svg",
          accessTypeLabel: "Cuenta completa",
          delivery: "automatico",
          credentials: [
            { label: "Usuario", value: "games.demo" },
            { label: "Contraseña", value: "G4mes-Ready" },
          ],
        },
        {
          id: "item-stream-manual",
          productName: "Streaming Familiar",
          logoUrl: "/placeholders/product-stream.svg",
          accessTypeLabel: "Acceso: Correo y contraseña",
          delivery: "manual",
          credentials: null,
        },
      ],
    },
    "pnx-2001": {
      id: "pnx-2001",
      numero: "PNX-2001",
      status: "pagado_manual",
      purchasedAt: "2026-12-01",
      paymentMethod: "Pago QR",
      currency: "BOB",
      totalCents: 4500,
      items: [
        {
          id: "item-manual-preview",
          productName: "Streaming Familiar",
          logoUrl: "/placeholders/product-stream.svg",
          accessTypeLabel: "Acceso: Correo y contraseña",
          delivery: "manual",
          credentials: null,
        },
      ],
    },
  },
};

export function getOrderConfirmationById(id: string) {
  return orderConfirmationMocks.ordersById[id] ?? null;
}

/**
 * Presets tipados del StatusModal — copy del brief PDP (UI-only).
 * Secundaria por defecto en el componente: «Cancelar».
 */
export const variantUnavailableModal = {
  status: "warning" as const,
  title: "Esta variante ya no está disponible",
  description:
    "Alguien se adelantó o el stock cambió. Elige otra denominación para seguir.",
  primaryLabel: "Elegir otra variante",
};

export const paymentFailedModal = {
  status: "error" as const,
  title: "No pudimos procesar tu pago",
  description:
    "No se descontó nada. Puedes reintentar el pago o cancelar y volver al producto.",
  primaryLabel: "Reintentar pago",
};

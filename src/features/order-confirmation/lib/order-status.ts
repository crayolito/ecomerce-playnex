import type { OrderConfirmationStatus } from "../../../../data/order-confirmation.types";

export type StatusBannerCopy = {
  title: string;
  description: string;
  tone: "success" | "warning";
};

export function statusBannerCopy(
  status: OrderConfirmationStatus,
): StatusBannerCopy {
  switch (status) {
    case "pagado_automatico":
      return {
        title: "Pago exitoso",
        description:
          "Tu pago fue confirmado y tu producto digital está listo.",
        tone: "success",
      };
    case "pagado_manual":
      return {
        title: "Pago confirmado",
        description:
          "Tu pedido está en preparación, te avisaremos cuando esté listo.",
        tone: "warning",
      };
  }
}

export function orderStatusBadgeLabel(
  status: OrderConfirmationStatus,
): string {
  switch (status) {
    case "pagado_automatico":
      return "Entregado";
    case "pagado_manual":
      return "En preparación";
  }
}

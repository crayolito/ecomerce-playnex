import { Button, Text } from "@react-email/components";
import type { OrderConfirmation } from "../data/order-confirmation.types";
import { EmailShell } from "./components/email-shell";
import { OrderSummary } from "./components/order-summary";
import { emailBrand } from "./lib/email-brand";
import { getOrdersUrl } from "./lib/email-links";

type PedidoEntregaManualPendienteProps = {
  order: OrderConfirmation;
};

/** Solo para preview del CLI — no se agrega a ordersById. */
const PREVIEW_MANUAL_ORDER: OrderConfirmation = {
  id: "preview-manual-pending",
  numero: "PNX-2001",
  status: "pagado_manual",
  purchasedAt: "2026-12-01",
  paymentMethod: "Pago QR",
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
};

export default function PedidoEntregaManualPendiente({
  order,
}: PedidoEntregaManualPendienteProps) {
  const ordersHref = getOrdersUrl();

  return (
    <EmailShell>
      <Text
        style={{
          margin: "0 0 16px",
          fontSize: "22px",
          fontWeight: 700,
          lineHeight: "30px",
          color: emailBrand.text,
        }}
      >
        Tu pago fue confirmado
      </Text>

      <Text
        style={{
          margin: "0 0 20px",
          fontSize: "15px",
          lineHeight: "24px",
          color: emailBrand.muted,
        }}
      >
        Estamos preparando tu pedido #{order.numero}. Te avisaremos por este
        medio en cuanto esté listo (normalmente en menos de 24h).
      </Text>

      <OrderSummary order={order} />

      <Button
        href={ordersHref}
        style={{
          backgroundColor: emailBrand.action,
          color: emailBrand.actionText,
          borderRadius: "8px",
          fontSize: "14px",
          fontWeight: 600,
          textDecoration: "none",
          textAlign: "center" as const,
          display: "inline-block",
          padding: "12px 20px",
        }}
      >
        Ver estado de mi pedido
      </Button>
    </EmailShell>
  );
}

PedidoEntregaManualPendiente.PreviewProps = {
  order: PREVIEW_MANUAL_ORDER,
} satisfies PedidoEntregaManualPendienteProps;

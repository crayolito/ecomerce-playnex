import { Button, Text } from "@react-email/components";
import { orderConfirmationMocks } from "../data/order-confirmation";
import type { OrderConfirmation } from "../data/order-confirmation.types";
import { formatVariantPrice } from "../src/features/product-detail/lib/format-variant-price";
import { EmailShell } from "./components/email-shell";
import { OrderSummary } from "./components/order-summary";
import { emailBrand } from "./lib/email-brand";
import { getOrdersUrl } from "./lib/email-links";

type PedidoEntregaManualPendienteProps = {
  order: OrderConfirmation;
};

/**
 * Preview de `pedido.manual_pendiente`: mismo copy que
 * `EMAIL_DEFAULTS["pedido.manual_pendiente"]`. Sin plazos prometidos y sin
 * datos hardcodeados fuera de `PreviewProps`.
 */
export default function PedidoEntregaManualPendiente({
  order,
}: PedidoEntregaManualPendienteProps) {
  const totalLabel = formatVariantPrice(order.totalCents, order.currency);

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
        Registramos el pago del pedido {order.numero} por {totalLabel}. Algunos
        ítems se entregan de forma manual, así que nuestro equipo va a coordinar
        la entrega con vos.
      </Text>

      <OrderSummary order={order} />

      <Button
        href={getOrdersUrl()}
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
        Ver mi pedido
      </Button>
    </EmailShell>
  );
}

PedidoEntregaManualPendiente.PreviewProps = {
  order: orderConfirmationMocks.ordersById["pnx-2001"],
} satisfies PedidoEntregaManualPendienteProps;

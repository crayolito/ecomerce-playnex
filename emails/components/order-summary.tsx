import { Column, Row, Section, Text } from "@react-email/components";
import type { OrderConfirmation } from "../../data/order-confirmation.types";
import { formatAccountDate } from "../../src/features/account/lib/format-account-date";
import { formatVariantPrice } from "../../src/features/product-detail/lib/format-variant-price";
import { emailBrand } from "../lib/email-brand";

type OrderSummaryProps = {
  order: OrderConfirmation;
};

export function OrderSummary({ order }: OrderSummaryProps) {
  const totalLabel = formatVariantPrice(order.totalCents, order.currency);

  return (
    <Section
      style={{
        backgroundColor: emailBrand.pageBg,
        borderRadius: "8px",
        border: `1px solid ${emailBrand.border}`,
        padding: "16px",
        marginBottom: "24px",
      }}
    >
      <Text
        style={{
          margin: "0 0 12px",
          fontSize: "13px",
          fontWeight: 600,
          textTransform: "uppercase" as const,
          letterSpacing: "0.04em",
          color: emailBrand.muted,
        }}
      >
        Resumen del pedido
      </Text>

      <Row style={{ marginBottom: "8px" }}>
        <Column style={{ width: "40%", verticalAlign: "top" }}>
          <Text
            style={{
              margin: "0",
              fontSize: "14px",
              color: emailBrand.muted,
            }}
          >
            N° de pedido
          </Text>
        </Column>
        <Column style={{ width: "60%", verticalAlign: "top" }}>
          <Text
            style={{
              margin: "0",
              fontSize: "14px",
              fontWeight: 600,
              color: emailBrand.text,
            }}
          >
            {order.numero}
          </Text>
        </Column>
      </Row>

      <Row style={{ marginBottom: "8px" }}>
        <Column style={{ width: "40%", verticalAlign: "top" }}>
          <Text
            style={{
              margin: "0",
              fontSize: "14px",
              color: emailBrand.muted,
            }}
          >
            Fecha
          </Text>
        </Column>
        <Column style={{ width: "60%", verticalAlign: "top" }}>
          <Text
            style={{
              margin: "0",
              fontSize: "14px",
              color: emailBrand.text,
            }}
          >
            {formatAccountDate(order.purchasedAt)}
          </Text>
        </Column>
      </Row>

      <Row>
        <Column style={{ width: "40%", verticalAlign: "top" }}>
          <Text
            style={{
              margin: "0",
              fontSize: "14px",
              color: emailBrand.muted,
            }}
          >
            Total
          </Text>
        </Column>
        <Column style={{ width: "60%", verticalAlign: "top" }}>
          <Text
            style={{
              margin: "0",
              fontSize: "14px",
              fontWeight: 600,
              color: emailBrand.text,
            }}
          >
            {totalLabel}
          </Text>
        </Column>
      </Row>
    </Section>
  );
}

import { Button, Column, Hr, Row, Section, Text } from "@react-email/components";
import { orderConfirmationMocks } from "../data/order-confirmation";
import type { OrderConfirmation } from "../data/order-confirmation.types";
import { EmailShell } from "./components/email-shell";
import { OrderSummary } from "./components/order-summary";
import { emailBrand } from "./lib/email-brand";
import { getOrderSupportWhatsAppHref } from "./lib/email-links";

type CredencialesEntregaAutomaticaProps = {
  order: OrderConfirmation;
};

export default function CredencialesEntregaAutomatica({
  order,
}: CredencialesEntregaAutomaticaProps) {
  const supportHref = getOrderSupportWhatsAppHref(order.numero);
  const itemsWithCredentials = order.items.filter(
    (item) => item.credentials && item.credentials.length > 0,
  );

  return (
    <EmailShell>
      <Text
        style={{
          margin: "0 0 20px",
          fontSize: "22px",
          fontWeight: 700,
          lineHeight: "30px",
          color: emailBrand.text,
        }}
      >
        ✅ Tu compra está lista
      </Text>

      <OrderSummary order={order} />

      {itemsWithCredentials.map((item) => (
        <Section
          key={item.id}
          style={{
            marginBottom: "20px",
            padding: "16px",
            borderRadius: "8px",
            border: `1px solid ${emailBrand.border}`,
            backgroundColor: emailBrand.cardBg,
          }}
        >
          <Text
            style={{
              margin: "0 0 12px",
              fontSize: "16px",
              fontWeight: 600,
              color: emailBrand.text,
            }}
          >
            {item.productName}
          </Text>

          {(item.credentials ?? []).map((field) => (
            <Row key={field.label} style={{ marginBottom: "8px" }}>
              <Column style={{ width: "40%", verticalAlign: "top" }}>
                <Text
                  style={{
                    margin: "0",
                    fontSize: "13px",
                    color: emailBrand.muted,
                  }}
                >
                  {field.label}
                </Text>
              </Column>
              <Column style={{ width: "60%", verticalAlign: "top" }}>
                <Text
                  style={{
                    margin: "0",
                    fontSize: "13px",
                    fontWeight: 600,
                    color: emailBrand.text,
                    wordBreak: "break-all" as const,
                  }}
                >
                  {field.value}
                </Text>
              </Column>
            </Row>
          ))}
        </Section>
      ))}

      <Hr
        style={{
          borderColor: emailBrand.border,
          borderTop: `1px solid ${emailBrand.border}`,
          margin: "8px 0 20px",
        }}
      />

      <Text
        style={{
          margin: "0 0 16px",
          fontSize: "14px",
          lineHeight: "22px",
          color: emailBrand.muted,
        }}
      >
        No compartas estas credenciales. Cualquier duda, contáctanos.
      </Text>

      <Button
        href={supportHref}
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
        Contactar soporte
      </Button>
    </EmailShell>
  );
}

CredencialesEntregaAutomatica.PreviewProps = {
  order: orderConfirmationMocks.ordersById["pnx-1002"],
} satisfies CredencialesEntregaAutomaticaProps;

import {
  Body,
  Container,
  Head,
  Hr,
  Html,
  Img,
  Section,
  Text,
} from "@react-email/components";
import type { ReactNode } from "react";
import { emailBrand } from "../lib/email-brand";
import { getLogoUrl, getSupportUrl } from "../lib/email-links";

type EmailShellProps = {
  children: ReactNode;
};

/**
 * Shell de los previews: mismo espíritu que el HTML productivo del renderer
 * (shell de 560 px, logo, footer con soporte, año dinámico y motivo del correo).
 * Sin links legales muertos: si no hay URL real, se omiten.
 */
export function EmailShell({ children }: EmailShellProps) {
  const year = new Date().getFullYear();

  return (
    <Html lang="es">
      <Head />
      <Body
        style={{
          margin: "0",
          padding: "0",
          backgroundColor: emailBrand.pageBg,
          fontFamily: emailBrand.fontFamily,
          color: emailBrand.text,
        }}
      >
        <Container
          style={{
            margin: "0 auto",
            padding: "32px 16px",
            maxWidth: "560px",
          }}
        >
          <Section
            style={{
              backgroundColor: emailBrand.cardBg,
              borderRadius: "12px",
              border: `1px solid ${emailBrand.border}`,
              padding: "28px 24px",
            }}
          >
            <Section style={{ marginBottom: "24px" }}>
              <Img
                src={getLogoUrl()}
                width="48"
                height="48"
                alt="PlayNexStore"
                style={{
                  display: "block",
                  marginBottom: "12px",
                  borderRadius: "8px",
                }}
              />
              <Text
                style={{
                  margin: "0",
                  fontSize: "18px",
                  fontWeight: 600,
                  lineHeight: "24px",
                  letterSpacing: "-0.02em",
                }}
              >
                <span style={{ color: emailBrand.text }}>PlayNex</span>
                <span style={{ color: emailBrand.action }}>Store</span>
              </Text>
            </Section>

            {children}

            <Hr
              style={{
                borderColor: emailBrand.border,
                borderTop: `1px solid ${emailBrand.border}`,
                margin: "28px 0 16px",
              }}
            />

            <Text
              style={{
                margin: "0 0 8px",
                fontSize: "13px",
                fontWeight: 600,
                color: emailBrand.text,
              }}
            >
              PlayNex Store
            </Text>
            <Text
              style={{
                margin: "0 0 8px",
                fontSize: "12px",
                lineHeight: "18px",
                color: emailBrand.muted,
              }}
            >
              Soporte:{" "}
              <a
                href={getSupportUrl()}
                style={{ color: emailBrand.action, textDecoration: "underline" }}
              >
                Centro de ayuda
              </a>
            </Text>
            <Text
              style={{
                margin: "0 0 8px",
                fontSize: "12px",
                lineHeight: "18px",
                color: emailBrand.muted,
              }}
            >
              © {year} PlayNex Store
            </Text>
            <Text
              style={{
                margin: "0",
                fontSize: "12px",
                lineHeight: "18px",
                color: emailBrand.muted,
              }}
            >
              Recibís este correo porque hiciste una compra o una acción en
              PlayNexStore.
            </Text>
          </Section>
        </Container>
      </Body>
    </Html>
  );
}

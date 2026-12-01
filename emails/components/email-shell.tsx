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
import { shopHomeMocks } from "../../data/shop-home";
import { emailBrand } from "../lib/email-brand";
import { getLogoUrl, resolvePublicHref } from "../lib/email-links";

type EmailShellProps = {
  children: ReactNode;
};

const COPYRIGHT_YEAR = 2026;

function legalLinks() {
  const legal = shopHomeMocks.footerGroups.find(
    (group) => group.title === "Legal",
  );
  const terminos = legal?.links.find((link) => link.label === "Términos");
  const privacidad = legal?.links.find((link) => link.label === "Privacidad");
  return {
    terminosHref: resolvePublicHref(terminos?.href ?? "#"),
    privacidadHref: resolvePublicHref(privacidad?.href ?? "#"),
  };
}

export function EmailShell({ children }: EmailShellProps) {
  const { terminosHref, privacidadHref } = legalLinks();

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
              © {COPYRIGHT_YEAR} PlayNex Store
            </Text>
            <Text
              style={{
                margin: "0",
                fontSize: "12px",
                lineHeight: "18px",
                color: emailBrand.muted,
              }}
            >
              <a
                href={terminosHref}
                style={{ color: emailBrand.action, textDecoration: "underline" }}
              >
                Términos
              </a>
              {" · "}
              <a
                href={privacidadHref}
                style={{ color: emailBrand.action, textDecoration: "underline" }}
              >
                Privacidad
              </a>
            </Text>
          </Section>
        </Container>
      </Body>
    </Html>
  );
}

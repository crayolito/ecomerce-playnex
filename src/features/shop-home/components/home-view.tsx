import { Fragment, type ReactNode } from "react";
import { CategoryTiles } from "./category-tiles";
import { HeroCarousel } from "./hero-carousel";
import { PaymentMethods } from "./payment-methods";
import { ProductsSection } from "./products-section";
import { TrustStrip } from "./trust-strip";
import type { PaymentMethod } from "../../../../data/shop-home.types";
import type { HomeViewData } from "../data/home-view-types";

type HomeViewProps = {
  data: HomeViewData;
};

function joinPaymentNames(methods: readonly PaymentMethod[]): string | null {
  const names = methods.map((method) => method.name.trim()).filter(Boolean);
  if (names.length === 0) return null;
  if (names.length === 1) return names[0];
  return `${names.slice(0, -1).join(", ")} o ${names[names.length - 1]}`;
}

/**
 * Cuerpo ordenado del home editable: recorre las secciones resueltas en el
 * orden del JSON, omite ocultas/vacías y conserva un único h1 accesible.
 *
 * El h1 visible vive en la banda brand del hero cuando hay arte de juegos; en
 * cualquier otro caso se emite un h1 accesible (`sr-only`) para no romper la
 * jerarquía. El chrome (header/footer/main) lo provee el layout de `(shop)`.
 */
export function HomeView({ data }: HomeViewProps) {
  const heroSection = data.sections.find((section) => section.type === "hero");
  const heroVisible = Boolean(heroSection && heroSection.visible);
  const heroHasSlides = Boolean(
    heroSection && heroSection.visible && heroSection.slides.length > 0,
  );
  const heroGames = data.heroGames ?? [];
  const hasVisibleHeroBand = heroVisible && heroGames.length > 0;

  const paymentsSection = data.sections.find(
    (section) => section.type === "payments" && section.visible,
  );
  const paymentMethods: readonly PaymentMethod[] =
    paymentsSection && paymentsSection.type === "payments"
      ? paymentsSection.methods
      : data.chrome.footer?.paymentMethods?.map((method) => ({
          id: method.code,
          name: method.name,
          imageSrc: "",
          imageAlt: method.name,
          imageWidth: 0,
          imageHeight: 0,
        })) ?? [];
  const paymentSummary = joinPaymentNames(paymentMethods);
  const categories = data.categories ?? [];
  const facts = data.facts ?? {
    manualAlertMinutes: null,
    supportWhatsapp: null,
    supportEmail: null,
  };

  const needsSrHeading = !hasVisibleHeroBand;
  const needsInlineSrHeading = needsSrHeading && heroHasSlides;

  const nodes: Array<{ key: string; node: ReactNode }> = [];
  if (needsSrHeading && !needsInlineSrHeading) {
    nodes.push({
      key: "sr-heading",
      node: (
        <h1 className="sr-only">
          PlayNexStore — tienda de productos digitales
        </h1>
      ),
    });
  }

  data.sections.forEach((section, index) => {
    if (!section.visible) return;
    if (section.type === "hero") {
      if (section.slides.length === 0 && heroGames.length === 0) return;
      nodes.push({
        key: "hero",
        node: (
          <HeroCarousel
            slides={section.slides}
            autoplay={section.autoplay}
            games={heroGames}
            paymentSummary={paymentSummary}
            withSrHeading={needsInlineSrHeading}
          />
        ),
      });
      return;
    }
    if (section.type === "promotions") {
      if (section.status !== "ok" || section.items.length === 0) return;
      nodes.push({
        key: `promotions-${index}`,
        node: (
          <Fragment>
            {categories.length > 0 ? (
              <CategoryTiles categories={categories} />
            ) : null}
            <ProductsSection
              title={section.title}
              subtitle={section.subtitle}
              items={section.items}
            />
          </Fragment>
        ),
      });
      return;
    }
    if (section.type === "why_us") {
      // S6 / dirección de arte §1: «Por qué elegirnos» se reemplaza por la
      // franja de confianza con datos operativos reales (métodos habilitados,
      // minutos de entrega manual y canal de soporte). Si no hay datos reales,
      // la franja no inventa claims y la sección se omite.
      if (section.features.length === 0) return;
      nodes.push({
        key: `trust-${index}`,
        node: (
          <TrustStrip
            paymentMethods={paymentMethods}
            manualAlertMinutes={facts.manualAlertMinutes}
            supportWhatsapp={facts.supportWhatsapp}
            supportEmail={facts.supportEmail}
          />
        ),
      });
      return;
    }
    if (section.methods.length === 0) return;
    nodes.push({
      key: `payments-${index}`,
      node: <PaymentMethods label={section.label} methods={section.methods} />,
    });
  });

  return (
    <>
      {nodes.map((entry) => (
        <Fragment key={entry.key}>{entry.node}</Fragment>
      ))}
    </>
  );
}

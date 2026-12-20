import { Fragment, type ReactNode } from "react";
import { CategoryTiles } from "./category-tiles";
import { HeroCarousel } from "./hero-carousel";
import { PaymentMethods } from "./payment-methods";
import { ProductsSection } from "./products-section";
import { WhyUsSection } from "./why-us-section";
import type { HomeViewData } from "../data/home-view-types";

type HomeViewProps = {
  data: HomeViewData;
};

/**
 * Cuerpo ordenado del home editable: recorre las secciones resueltas en el
 * orden del JSON, omite ocultas/vacías y conserva un único h1 accesible.
 * S1: el carrusel es el héroe protagonista (sin banda brand estática).
 * S2: las ofertas destacadas van antes que la grilla de categorías.
 * S4: «Por qué elegirnos» vuelve como sección editable.
 */
export function HomeView({ data }: HomeViewProps) {
  const categories = data.categories ?? [];
  const nodes: Array<{ key: string; node: ReactNode }> = [
    {
      key: "sr-heading",
      node: (
        <h1 className="sr-only">
          PlayNexStore — tienda de productos digitales
        </h1>
      ),
    },
  ];

  data.sections.forEach((section, index) => {
    if (!section.visible) return;
    if (section.type === "hero") {
      if (section.slides.length === 0) return;
      nodes.push({
        key: `hero-${index}`,
        node: (
          <HeroCarousel
            slides={section.slides}
            autoplay={section.autoplay}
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
            <ProductsSection
              title={section.title}
              subtitle={section.subtitle}
              items={section.items}
            />
            {categories.length > 0 ? (
              <CategoryTiles categories={categories} />
            ) : null}
          </Fragment>
        ),
      });
      return;
    }
    if (section.type === "why_us") {
      if (section.features.length === 0) return;
      nodes.push({
        key: `why-us-${index}`,
        node: (
          <WhyUsSection
            title={section.title}
            subtitle={section.subtitle}
            features={section.features}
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

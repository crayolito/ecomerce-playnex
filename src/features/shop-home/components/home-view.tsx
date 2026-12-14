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
 * orden del JSON, omite ocultas/vacías y conserva un h1 accesible siempre.
 * El chrome (header/footer/main) lo provee el layout de `(shop)`.
 */
export function HomeView({ data }: HomeViewProps) {
  return (
    <>
      <h1 className="sr-only">PlayNexStore — tienda de productos digitales</h1>
      {data.sections.map((section) => {
        if (!section.visible) return null;
        if (section.type === "hero") {
          if (section.slides.length === 0) return null;
          return (
            <HeroCarousel
              key="hero"
              slides={section.slides}
              autoplay={section.autoplay}
            />
          );
        }
        if (section.type === "promotions") {
          if (section.status !== "ok" || section.items.length === 0) {
            return null;
          }
          return (
            <ProductsSection
              key="promotions"
              title={section.title}
              subtitle={section.subtitle}
              products={section.items.map((item) => item.product)}
            />
          );
        }
        if (section.type === "why_us") {
          if (section.features.length === 0) return null;
          return (
            <WhyUsSection
              key="why_us"
              title={section.title}
              subtitle={section.subtitle}
              features={section.features}
            />
          );
        }
        if (section.methods.length === 0) return null;
        return (
          <PaymentMethods
            key="payments"
            label={section.label}
            methods={section.methods}
          />
        );
      })}
    </>
  );
}

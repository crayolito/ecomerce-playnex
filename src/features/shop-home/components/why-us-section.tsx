import type { Feature } from "../../../../data/shop-home.types";
import { FeatureCard } from "./feature-card";

type WhyUsSectionProps = {
  title: string;
  subtitle: string;
  features: Feature[];
  /** Default: start (Home). Center alinea el bloque de título. */
  headingAlign?: "start" | "center";
  /**
   * Clases del grid de FeatureCard.
   * Default Home: 1 → 2 → 3. Soporte pasa 1 → 3 para no dejar una card huérfana.
   */
  gridClassName?: string;
};

export function WhyUsSection({
  title,
  subtitle,
  features,
  headingAlign = "start",
  gridClassName = "grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3",
}: WhyUsSectionProps) {
  const headingCentered = headingAlign === "center";

  return (
    <section
      aria-labelledby="why-us-heading"
      className="mx-auto w-full max-w-6xl px-4 py-8 sm:px-6 sm:py-12"
    >
      <div
        className={[
          "mb-8 max-w-2xl",
          headingCentered ? "mx-auto text-center" : "",
        ].join(" ")}
      >
        <h2
          id="why-us-heading"
          className="text-h2 font-semibold tracking-tight text-text"
        >
          {title}
        </h2>
        <p className="mt-2 text-sm text-muted">{subtitle}</p>
      </div>

      <div className={gridClassName}>
        {features.map((feature) => (
          <FeatureCard key={feature.id} feature={feature} />
        ))}
      </div>
    </section>
  );
}

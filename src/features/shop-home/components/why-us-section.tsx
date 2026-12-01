import type { Feature } from "../../../../data/shop-home.types";
import { FeatureCard } from "./feature-card";

type WhyUsSectionProps = {
  title: string;
  subtitle: string;
  features: Feature[];
};

export function WhyUsSection({
  title,
  subtitle,
  features,
}: WhyUsSectionProps) {
  return (
    <section
      aria-labelledby="why-us-heading"
      className="mx-auto w-full max-w-6xl px-4 py-12 sm:px-6"
    >
      <div className="mb-8 max-w-2xl">
        <h2 id="why-us-heading" className="text-2xl font-semibold text-text">
          {title}
        </h2>
        <p className="mt-2 text-sm text-muted">{subtitle}</p>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {features.map((feature) => (
          <FeatureCard key={feature.id} feature={feature} />
        ))}
      </div>
    </section>
  );
}

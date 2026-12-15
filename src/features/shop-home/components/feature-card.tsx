import type { Feature } from "../../../../data/shop-home.types";
import { CategoryIcon } from "./category-icon";

type FeatureCardProps = {
  feature: Feature;
};

export function FeatureCard({ feature }: FeatureCardProps) {
  return (
    <article className="flex h-full flex-col gap-3 rounded-xl bg-surface p-4 shadow-elevate-sm sm:p-5">
      <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-bg text-action-text">
        <CategoryIcon id={feature.icon} className="h-5 w-5" />
      </div>
      <h3 className="text-sm font-semibold text-text sm:text-base">
        {feature.title}
      </h3>
      <p className="text-sm text-muted">{feature.description}</p>
    </article>
  );
}

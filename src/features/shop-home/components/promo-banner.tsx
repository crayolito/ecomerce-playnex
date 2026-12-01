import Link from "next/link";
import type { HeaderPromo } from "../../../../data/shop-home.types";
import { CategoryIcon } from "./category-icon";

type PromoBannerProps = {
  promo: HeaderPromo | null;
};

/**
 * Franja promocional bajo el header principal.
 * Sin oferta activa → null (cero espacio / fondo vacío).
 */
export function PromoBanner({ promo }: PromoBannerProps) {
  if (!promo || !promo.active) return null;

  return (
    <div
      data-testid="header-promo-banner"
      className="flex min-h-14 items-center justify-center px-4 py-2 text-sm text-text sm:min-h-16"
      style={{
        backgroundImage:
          "linear-gradient(90deg, var(--color-brand) 0%, var(--color-action) 50%, var(--color-brand) 100%)",
      }}
      role="region"
      aria-label="Promoción activa"
    >
      <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-center gap-x-3 gap-y-1">
        <CategoryIcon
          id={promo.icon}
          className="h-5 w-5 shrink-0 text-text"
        />
        <p className="text-center font-medium">{promo.message}</p>
        <Link
          href={promo.href}
          className="inline-flex min-h-11 items-center rounded-lg bg-bg/25 px-3 text-sm font-semibold text-text underline-offset-2 transition-[filter] duration-150 ease-out hover:brightness-125 hover:underline active:brightness-90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-text"
        >
          {promo.ctaLabel}
        </Link>
      </div>
    </div>
  );
}

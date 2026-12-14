import Link from "next/link";
import type { CategoryIconId } from "../../../../data/home-editable.types";
import { safePublicHref } from "../lib/safe-href";
import { CategoryIcon } from "./category-icon";

export type PromoBannerPromo = {
  id: string;
  message: string;
  ctaLabel: string;
  href: string | null;
  external?: boolean;
  rel?: "noopener noreferrer";
  icon: CategoryIconId;
  active: boolean;
};

type PromoBannerProps = {
  promo: PromoBannerPromo | null;
};

/**
 * Franja promocional bajo el header principal.
 * Sin oferta activa → null (cero espacio / fondo vacío).
 * Destino `none` o inválido ⇒ CTA como texto, sin ancla.
 */
export function PromoBanner({ promo }: PromoBannerProps) {
  if (!promo || !promo.active) return null;
  const href = safePublicHref(promo.href);
  const ctaClass =
    "inline-flex min-h-11 items-center rounded-lg bg-bg/25 px-3 text-sm font-semibold text-text underline-offset-2 transition-[filter] duration-150 ease-out hover:brightness-125 hover:underline active:brightness-90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-text";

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
        {href ? (
          promo.external ? (
            <a
              href={href}
              rel={promo.rel ?? "noopener noreferrer"}
              className={ctaClass}
            >
              {promo.ctaLabel}
            </a>
          ) : (
            <Link href={href} className={ctaClass}>
              {promo.ctaLabel}
            </Link>
          )
        ) : (
          <span data-testid="header-promo-cta-text" className={ctaClass}>
            {promo.ctaLabel}
          </span>
        )}
      </div>
    </div>
  );
}

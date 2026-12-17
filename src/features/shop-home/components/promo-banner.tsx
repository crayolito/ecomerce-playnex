import type { CategoryIconId } from "../../../../data/home-editable.types";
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
 * Solo icono + mensaje (S6): sin botón/enlace "Ver oferta".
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
      </div>
    </div>
  );
}

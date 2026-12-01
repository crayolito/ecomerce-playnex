import Image from "next/image";
import type { Product } from "../../../../data/product-detail.types";
import { isPromotionActive } from "../lib/promotion-price";

type ProductHeroProps = {
  product: Product;
};

function PromotionBadge({
  porcentajeDescuento,
  etiqueta,
}: {
  porcentajeDescuento: number;
  etiqueta?: string;
}) {
  const label = etiqueta?.trim() || "Oferta";
  return (
    <div
      className="absolute right-3 top-3 z-20 flex items-center gap-2 sm:right-4 sm:top-4"
      data-testid="promotion-badge"
    >
      <span className="rounded-md bg-brand px-2.5 py-1 text-xs font-semibold text-text">
        {label}
      </span>
      <span className="rounded-md bg-action px-2.5 py-1 text-xs font-semibold tabular-nums text-text">
        -{porcentajeDescuento}%
      </span>
    </div>
  );
}

/**
 * Hero compuesto: fondo + gradiente + tile + texto al lado del tile.
 * El texto nunca se superpone al tile (flex row / col con min-w-0 + line-clamp).
 */
export function ProductHero({ product }: ProductHeroProps) {
  const tileSrc = product.tileSrc ?? product.imageSrc;
  const tileAlt = product.tileAlt ?? product.imageAlt;
  const showPromo = isPromotionActive(product.promotion);

  return (
    <header className="relative overflow-hidden rounded-2xl bg-surface">
      <div className="relative aspect-[3/1] min-h-40 w-full sm:min-h-48">
        <Image
          src={product.imageSrc}
          alt={product.imageAlt}
          width={product.imageWidth}
          height={product.imageHeight}
          unoptimized
          priority
          className="absolute inset-0 h-full w-full object-cover"
        />

        {/* Gradiente inferior para legibilidad del texto sobre el fondo */}
        <div
          aria-hidden="true"
          className="absolute inset-x-0 bottom-0 z-10 h-1/2 bg-gradient-to-t from-bg via-bg/80 to-transparent"
        />

        {showPromo && product.promotion ? (
          <PromotionBadge
            porcentajeDescuento={product.promotion.porcentajeDescuento}
            etiqueta={product.promotion.etiqueta}
          />
        ) : null}

        <div className="absolute inset-x-0 bottom-0 z-20 p-4 sm:p-5">
          <div className="flex flex-col items-start gap-3 sm:flex-row sm:items-center sm:gap-4">
            {/* ProductTile — ancho fijo; fondo opaco; separado del hero */}
            <div className="h-28 w-28 shrink-0 overflow-hidden rounded-xl bg-surface shadow-[0_4px_14px_rgba(0,0,0,0.45)] sm:h-36 sm:w-36">
              <Image
                src={tileSrc}
                alt={tileAlt}
                width={160}
                height={160}
                unoptimized
                className="h-full w-full object-cover"
              />
            </div>

            {/* Categoría + título: flex-1, nunca tapa el tile */}
            <div className="min-w-0 flex-1 sm:self-center">
              <p className="text-sm font-medium text-muted">{product.category}</p>
              <h1 className="mt-1 line-clamp-2 text-xl font-bold tracking-tight text-text sm:text-2xl lg:text-3xl">
                {product.name}
              </h1>
            </div>
          </div>
        </div>
      </div>
    </header>
  );
}

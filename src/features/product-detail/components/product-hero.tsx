import Image from "next/image";
import type { Product } from "../../../../data/product-detail.types";
import { isPromotionActive } from "../lib/promotion-price";

type ProductHeroProps = {
  product: Product;
};

/** ProductTile fijo (120–160px). */
const TILE_PX = 136;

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
      className="absolute right-4 top-4 z-30 flex items-center gap-2 sm:right-6"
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

function ProductTile({ src, alt }: { src: string; alt: string }) {
  return (
    <div
      data-testid="product-tile"
      className="shrink-0 overflow-hidden rounded-xl bg-surface shadow-[0_4px_16px_rgba(0,0,0,0.4)] ring-1 ring-surface"
      style={{ width: TILE_PX, height: TILE_PX }}
    >
      <Image
        src={src}
        alt={alt}
        width={TILE_PX}
        height={TILE_PX}
        unoptimized
        className="h-full w-full object-cover"
      />
    </div>
  );
}

/**
 * Banner full-bleed bajo el Header.
 * Imagen panorámica a todo el ancho; tile + textos alineados al gutters de la tienda (max-w-6xl).
 */
export function ProductHero({ product }: ProductHeroProps) {
  const tileSrc = product.tileSrc ?? product.imageSrc;
  const tileAlt = product.tileAlt ?? product.imageAlt;
  const showPromo = isPromotionActive(product.promotion);

  return (
    <header
      className="relative w-full overflow-hidden bg-bg"
      data-testid="product-hero"
    >
      <div
        className="relative w-full aspect-[5/2] sm:aspect-[3/1]"
        style={{ minHeight: TILE_PX + 64 }}
      >
        <Image
          src={product.imageSrc}
          alt={product.imageAlt}
          width={product.imageWidth}
          height={product.imageHeight}
          unoptimized
          priority
          className="absolute inset-0 z-0 h-full w-full object-cover"
        />

        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 bottom-0 z-10 h-[65%] bg-gradient-to-t from-bg via-bg/70 to-transparent"
        />

        {showPromo && product.promotion ? (
          <PromotionBadge
            porcentajeDescuento={product.promotion.porcentajeDescuento}
            etiqueta={product.promotion.etiqueta}
          />
        ) : null}

        {/* Overlay alineado a los márgenes razonables de la tienda */}
        <div className="absolute inset-x-0 bottom-0 z-20">
          <div className="mx-auto flex w-full max-w-6xl flex-row items-center gap-4 px-4 pb-5 pt-3 sm:gap-5 sm:px-6 sm:pb-6">
            <ProductTile src={tileSrc} alt={tileAlt} />
            <div className="min-w-0 flex-1">
              <p className="text-sm text-muted">{product.category}</p>
              <h1 className="mt-1 line-clamp-2 text-2xl font-bold tracking-tight text-text sm:text-3xl">
                {product.name}
              </h1>
            </div>
          </div>
        </div>
      </div>
    </header>
  );
}

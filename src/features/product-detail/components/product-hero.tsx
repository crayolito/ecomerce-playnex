import Image from "next/image";
import type { Product } from "../../../../data/product-detail.types";
import { isPromotionActive } from "../lib/promotion-price";

type ProductHeroProps = {
  product: Product;
};

/** Desktop: 144px (rango 120–160 del brief). Mobile: 96px. */
const TILE_DESKTOP_PX = 144;

/** Elevación lg del sistema (tokens en globals.css). */
const TILE_SHADOW = "shadow-elevate-lg";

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
      className="absolute top-3 right-4 z-30 flex items-center gap-2"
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
      className={[
        "h-24 w-24 shrink-0 overflow-hidden rounded-xl bg-surface ring-1 ring-surface sm:h-36 sm:w-36",
        TILE_SHADOW,
      ].join(" ")}
    >
      <Image
        src={src}
        alt={alt}
        width={TILE_DESKTOP_PX}
        height={TILE_DESKTOP_PX}
        unoptimized
        className="h-full w-full object-cover"
      />
    </div>
  );
}

/**
 * Dos capas en un solo bloque:
 * 1) Fondo panorámico (~3:1) + gradiente oscuro abajo→arriba.
 * 2) Overlay inferior: ProductTile (izq) + categoría/título (derecha, flex-1).
 * min-height acompaña al tile (96px mobile / 144px sm+) para que no desborde.
 */
export function ProductHero({ product }: ProductHeroProps) {
  const tileSrc = product.tileSrc ?? product.imageSrc;
  const tileAlt = product.tileAlt ?? product.imageAlt;
  const showPromo = isPromotionActive(product.promotion);

  return (
    <header className="relative w-full bg-bg" data-testid="product-hero">
      <div className="relative w-full aspect-[3/1] min-h-32 sm:min-h-44">
        {/* Capa fondo */}
        <div className="absolute inset-0 z-0 overflow-hidden">
          <Image
            src={product.imageSrc}
            alt={product.imageAlt}
            width={product.imageWidth}
            height={product.imageHeight}
            unoptimized
            priority
            className="absolute inset-0 h-full w-full object-cover"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 z-10"
            style={{
              background:
                "linear-gradient(to top, var(--color-bg) 0%, color-mix(in srgb, var(--color-bg) 70%, transparent) 45%, color-mix(in srgb, var(--color-bg) 30%, transparent) 100%)",
            }}
          />
        </div>

        {/* Capa superpuesta — esquina inferior izquierda */}
        <div className="absolute inset-x-0 bottom-0 z-20 px-4 pb-4 sm:px-6">
          <div className="mx-auto flex w-full max-w-6xl items-center gap-4">
            <ProductTile src={tileSrc} alt={tileAlt} />
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold uppercase tracking-wide text-muted">
                {product.category}
              </p>
              <h1 className="mt-1 line-clamp-2 text-xl font-bold tracking-tight text-text sm:text-2xl">
                {product.name}
              </h1>
            </div>
          </div>
        </div>

        {showPromo && product.promotion ? (
          <PromotionBadge
            porcentajeDescuento={product.promotion.porcentajeDescuento}
            etiqueta={product.promotion.etiqueta}
          />
        ) : null}
      </div>
    </header>
  );
}

import Image from "next/image";
import type { Product } from "../../../../data/product-detail.types";
import { isPromotionActive } from "../lib/promotion-price";

type ProductHeroProps = {
  product: Product;
};

/** ProductTile fijo (120–160px). */
const TILE_PX = 144;
/** Alto del banner de categoría (compacto). */
const BANNER_PX = 160;
/** Cuánto sobresale el tile por debajo del banner. */
const TILE_OVERHANG_PX = 48;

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
      className="absolute z-30 flex items-center gap-2"
      style={{ top: 12, right: 16 }}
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
      className="shrink-0 overflow-hidden rounded-xl bg-surface shadow-[0_8px_24px_rgba(0,0,0,0.55)] ring-1 ring-surface"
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
 * Banner de categoría compacto + ProductTile ENCIMA (sobresale abajo).
 * Alturas/posicionamiento en style inline: utilities inset/h-* no están
 * entrando al CSS generado en este entorno.
 */
export function ProductHero({ product }: ProductHeroProps) {
  const tileSrc = product.tileSrc ?? product.imageSrc;
  const tileAlt = product.tileAlt ?? product.imageAlt;
  const showPromo = isPromotionActive(product.promotion);

  return (
    <header
      className="relative w-full bg-bg"
      data-testid="product-hero"
      style={{ paddingBottom: TILE_OVERHANG_PX }}
    >
      <div className="relative w-full" style={{ height: BANNER_PX }}>
        {/* Capa categoría: full-bleed bajo el header */}
        <div
          className="overflow-hidden"
          style={{
            position: "absolute",
            top: 0,
            right: 0,
            bottom: 0,
            left: 0,
          }}
        >
          <Image
            src={product.imageSrc}
            alt={product.imageAlt}
            width={product.imageWidth}
            height={product.imageHeight}
            unoptimized
            priority
            style={{
              position: "absolute",
              top: 0,
              left: 0,
              width: "100%",
              height: "100%",
              objectFit: "cover",
            }}
          />
          <div
            aria-hidden="true"
            style={{
              position: "absolute",
              top: 0,
              left: 0,
              width: "100%",
              height: "100%",
              background:
                "linear-gradient(to top, var(--color-bg) 0%, color-mix(in srgb, var(--color-bg) 75%, transparent) 40%, color-mix(in srgb, var(--color-bg) 35%, transparent) 100%)",
              pointerEvents: "none",
              zIndex: 10,
            }}
          />
          {showPromo && product.promotion ? (
            <PromotionBadge
              porcentajeDescuento={product.promotion.porcentajeDescuento}
              etiqueta={product.promotion.etiqueta}
            />
          ) : null}
        </div>

        {/* Tile sobre la categoría, colgando hacia el contenido */}
        <div
          className="z-20"
          style={{
            position: "absolute",
            left: 0,
            right: 0,
            bottom: 0,
            transform: `translateY(${TILE_OVERHANG_PX}px)`,
          }}
        >
          <div className="mx-auto flex w-full max-w-6xl flex-row items-end gap-4 px-4 sm:gap-5 sm:px-6">
            <ProductTile src={tileSrc} alt={tileAlt} />
            <div
              className="min-w-0 flex-1"
              style={{ paddingBottom: TILE_OVERHANG_PX + 8 }}
            >
              <p className="text-sm font-semibold uppercase tracking-wide text-muted sm:text-base">
                {product.category}
              </p>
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

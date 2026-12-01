import Image from "next/image";
import type { Product } from "../../../../data/product-detail.types";
import { isPromotionActive } from "../lib/promotion-price";

type ProductHeroProps = {
  product: Product;
};

/** ProductTile fijo (120–160px), centrado sobre la categoría. */
const TILE_PX = 144;
/** Alto del banner de categoría. */
const BANNER_PX = 168;
/** Cuánto sobresale el tile por debajo del banner. */
const TILE_OVERHANG_PX = 40;
/** Espacio extra bajo el tile para categoría + título centrados. */
const TITLE_BLOCK_PX = 72;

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
 * Imagen de categoría a todo el ancho + imagen de producto centrada encima.
 * Sin pegar el tile a los bordes laterales de la tienda.
 */
export function ProductHero({ product }: ProductHeroProps) {
  const tileSrc = product.tileSrc ?? product.imageSrc;
  const tileAlt = product.tileAlt ?? product.imageAlt;
  const showPromo = isPromotionActive(product.promotion);

  return (
    <header
      className="relative w-full bg-bg"
      data-testid="product-hero"
      style={{ paddingBottom: TILE_OVERHANG_PX + TITLE_BLOCK_PX }}
    >
      <div className="relative w-full" style={{ height: BANNER_PX }}>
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
                "linear-gradient(to top, var(--color-bg) 0%, color-mix(in srgb, var(--color-bg) 70%, transparent) 45%, color-mix(in srgb, var(--color-bg) 30%, transparent) 100%)",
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

        {/* Tile + título centrados (no al borde lateral) */}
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
          <div className="mx-auto flex w-full max-w-6xl flex-col items-center gap-3 px-4 text-center sm:px-6">
            <ProductTile src={tileSrc} alt={tileAlt} />
            <div className="min-w-0 max-w-xl" style={{ paddingBottom: 4 }}>
              <p className="text-sm font-semibold uppercase tracking-wide text-muted">
                {product.category}
              </p>
              <h1 className="mt-1 line-clamp-2 text-xl font-bold tracking-tight text-text sm:text-2xl">
                {product.name}
              </h1>
            </div>
          </div>
        </div>
      </div>
    </header>
  );
}

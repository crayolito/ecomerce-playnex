import Image from "next/image";
import type { Product } from "../../../../data/product-detail.types";
import { isPromotionActive } from "../lib/promotion-price";

type ProductHeroProps = {
  product: Product;
};

/** Tamaño fijo del ProductTile (dentro del rango 120–160px). No flex-grow. */
const TILE_PX = 140;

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
      className="absolute right-3 top-3 z-30 flex items-center gap-2 sm:right-4 sm:top-4"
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

function ProductTile({
  src,
  alt,
}: {
  src: string;
  alt: string;
}) {
  return (
    <div
      data-testid="product-tile"
      className="shrink-0 overflow-hidden rounded-xl bg-surface shadow-[0_4px_14px_rgba(0,0,0,0.45)]"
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
 * ESTRUCTURA OBLIGATORIA (no reinterpretar):
 * - Capa 1: imagen panorámica full-width (~3:1) + gradiente oscuro abajo→arriba
 * - Capa 2: ProductTile superpuesto esquina inferior izquierda (tamaño fijo)
 * - Derecha del tile: categoría + h1 (flex-1, centrados al tile), sin invadir el tile
 * El tile vive DENTRO de la imagen de fondo, nunca fuera.
 */
export function ProductHero({ product }: ProductHeroProps) {
  const tileSrc = product.tileSrc ?? product.imageSrc;
  const tileAlt = product.tileAlt ?? product.imageAlt;
  const showPromo = isPromotionActive(product.promotion);

  return (
    <header
      className="relative w-full overflow-hidden rounded-2xl bg-surface"
      data-testid="product-hero"
    >
      {/* Marco del hero: panorama 3:1; min-height garantiza que el tile quepa DENTRO */}
      <div
        className="relative w-full aspect-[3/1]"
        style={{ minHeight: TILE_PX + 48 }}
      >
        {/* Capa 1 — fondo */}
        <Image
          src={product.imageSrc}
          alt={product.imageAlt}
          width={product.imageWidth}
          height={product.imageHeight}
          unoptimized
          priority
          className="absolute inset-0 z-0 h-full w-full object-cover"
        />

        {/* Gradiente oscuro de abajo hacia arriba (legibilidad) */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 bottom-0 z-10 h-[55%] bg-gradient-to-t from-bg via-bg/75 to-transparent"
        />

        {showPromo && product.promotion ? (
          <PromotionBadge
            porcentajeDescuento={product.promotion.porcentajeDescuento}
            etiqueta={product.promotion.etiqueta}
          />
        ) : null}

        {/* Capa 2 + texto: anclados al borde inferior IZQUIERDO, SOBRE el fondo */}
        <div className="absolute inset-x-0 bottom-0 z-20 p-4 sm:p-5">
          <div className="flex flex-row items-center gap-3 sm:gap-4">
            <ProductTile src={tileSrc} alt={tileAlt} />

            <div className="min-w-0 flex-1">
              <p className="text-sm font-medium text-muted">{product.category}</p>
              <h1 className="mt-0.5 line-clamp-2 text-xl font-bold tracking-tight text-text sm:text-2xl lg:text-3xl">
                {product.name}
              </h1>
            </div>
          </div>
        </div>
      </div>
    </header>
  );
}

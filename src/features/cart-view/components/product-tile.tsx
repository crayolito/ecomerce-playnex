import Image from "next/image";

/** Duplicado visual del ProductTile PDP — NO importar ni editar product-hero. */
const TILE_PX = 144;

/**
 * Misma elevación lg que PDP ProductTile (duplicación deliberada; no extraer).
 * @see src/features/product-detail/components/product-hero.tsx
 */
const TILE_SHADOW = "shadow-elevate-lg";

type ProductTileProps = {
  src: string;
  alt: string;
};

export function ProductTile({ src, alt }: ProductTileProps) {
  return (
    <div
      data-testid="product-tile"
      className={[
        "shrink-0 overflow-hidden rounded-xl bg-surface ring-1 ring-surface",
        TILE_SHADOW,
      ].join(" ")}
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

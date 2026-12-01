import Image from "next/image";
import Link from "next/link";
import type { RelatedProduct } from "../../../../data/product-detail.types";

type ProductTileMiniProps = {
  product: RelatedProduct;
};

/**
 * Tile chico de una fila: imagen cuadrada + nombre en 1 línea.
 */
export function ProductTileMini({ product }: ProductTileMiniProps) {
  return (
    <Link
      href={`/productos/${product.id}`}
      className="group flex min-w-0 flex-col gap-1.5"
      data-testid="product-tile-mini"
    >
      <div className="aspect-square w-full overflow-hidden rounded-lg bg-surface">
        <Image
          src={product.imageSrc}
          alt={product.imageAlt}
          width={product.imageWidth}
          height={product.imageHeight}
          unoptimized
          className="h-full w-full object-cover transition-[filter] duration-150 ease-out group-hover:brightness-110"
        />
      </div>
      <p className="truncate text-xs font-medium text-text sm:text-sm">
        {product.name}
      </p>
    </Link>
  );
}

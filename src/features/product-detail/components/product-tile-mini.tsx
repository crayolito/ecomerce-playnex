import Image from "next/image";
import Link from "next/link";
import type { RelatedProduct } from "../../../../data/product-detail.types";

type ProductTileMiniProps = {
  product: RelatedProduct;
};

/**
 * Imagen dominante (~80–85% del alto con tile cuadrado + 1 línea de texto) +
 * nombre truncado. Sin precio, categoría, badge ni botón. Toda la tarjeta es link.
 */
export function ProductTileMini({ product }: ProductTileMiniProps) {
  return (
    <Link
      href={`/productos/${product.slug}`}
      className="elevate-interactive group flex min-w-0 flex-col gap-1.5 rounded-lg"
      data-testid="product-tile-mini"
    >
      <div className="aspect-square w-full overflow-hidden rounded-lg bg-surface shadow-elevate-sm">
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

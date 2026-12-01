import Image from "next/image";
import Link from "next/link";
import type { RelatedProduct } from "../../../../data/product-detail.types";

type ProductTileMiniProps = {
  product: RelatedProduct;
};

/**
 * Vista rápida de relacionado — NO reutilizar ProductCard del Home.
 * Imagen dominante (~80–85% del alto) + nombre (1 línea). Sin precio/categoría/CTA.
 */
export function ProductTileMini({ product }: ProductTileMiniProps) {
  return (
    <Link
      href={`/productos/${product.id}`}
      className="group flex flex-col gap-2"
      data-testid="product-tile-mini"
    >
      <div className="aspect-[4/5] w-full overflow-hidden rounded-xl bg-surface">
        <Image
          src={product.imageSrc}
          alt={product.imageAlt}
          width={product.imageWidth}
          height={product.imageHeight}
          unoptimized
          className="h-full w-full object-cover transition-[filter] duration-150 ease-out group-hover:brightness-110"
        />
      </div>
      <p className="truncate text-sm font-medium text-text">{product.name}</p>
    </Link>
  );
}

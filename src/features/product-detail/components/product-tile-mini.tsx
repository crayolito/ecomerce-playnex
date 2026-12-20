import Link from "next/link";
import { ProductImage } from "@/components/ui/product-image";
import type { RelatedProduct } from "../../../../data/product-detail.types";

type ProductTileMiniProps = {
  product: RelatedProduct;
};

/**
 * Card de "También te puede interesar": misma card 4:5 del Home, arte real a
 * sangre o fallback brand; toda la card es link.
 */
export function ProductTileMini({ product }: ProductTileMiniProps) {
  return (
    <Link
      href={`/productos/${product.slug}`}
      className="group flex min-w-0 flex-col overflow-hidden rounded-lg border border-white/10 bg-surface transition-[border-color] duration-150 ease-out hover:border-white/30 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action motion-reduce:transition-none"
      data-testid="product-tile-mini"
    >
      <ProductImage
        src={product.imageSrc}
        alt={product.imageAlt || product.name}
        name={product.name}
        width={product.imageWidth}
        height={product.imageHeight}
        sizes="(max-width: 768px) 50vw, 20vw"
        aspectClassName="aspect-[4/5] rounded-none"
        fallbackSize="sm"
      />
      <p className="line-clamp-2 p-2 text-sm font-medium leading-snug text-text">{product.name}</p>
    </Link>
  );
}

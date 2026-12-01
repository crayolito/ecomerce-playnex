import Image from "next/image";
import Link from "next/link";
import type { RelatedProduct } from "../../../../data/product-detail.types";
import { formatPrice } from "@/features/shop-home/lib/format-price";

type ProductTileMiniProps = {
  product: RelatedProduct;
};

/**
 * Vista rápida de relacionado — NO reutilizar ProductCard del Home.
 * Solo imagen + nombre (1 línea) + precio "Desde …". Toda la tarjeta es el link.
 */
export function ProductTileMini({ product }: ProductTileMiniProps) {
  const priceLabel = formatPrice({
    amountCents: product.fromPriceCentavos,
    kind: "desde",
    currency: "USD",
  });

  return (
    <Link
      href={`/productos/${product.id}`}
      className="group flex w-36 shrink-0 flex-col gap-2 sm:w-auto"
      data-testid="product-tile-mini"
    >
      <div className="aspect-square w-full overflow-hidden rounded-xl bg-surface">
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
      <p className="text-xs tabular-nums text-muted">{priceLabel}</p>
    </Link>
  );
}

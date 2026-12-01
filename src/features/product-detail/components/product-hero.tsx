import Image from "next/image";
import type { Product } from "../../../../data/product-detail.types";

type ProductHeroProps = {
  product: Product;
};

export function ProductHero({ product }: ProductHeroProps) {
  return (
    <header className="flex flex-col gap-4">
      <div className="overflow-hidden rounded-2xl bg-surface">
        <Image
          src={product.imageSrc}
          alt={product.imageAlt}
          width={product.imageWidth}
          height={product.imageHeight}
          unoptimized
          className="h-auto w-full object-cover"
          priority
        />
      </div>

      <div className="flex flex-col gap-2">
        <p className="text-sm font-medium text-muted">{product.category}</p>
        <h1 className="text-2xl font-semibold text-text sm:text-3xl">
          {product.name}
        </h1>
      </div>
    </header>
  );
}

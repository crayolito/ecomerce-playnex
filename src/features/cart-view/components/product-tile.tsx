import { ProductImage } from "@/components/ui/product-image";

type ProductTileProps = {
  src: string;
  alt: string;
  name?: string;
};

/**
 * Miniatura del carrito con arte real 4:5 (dirección de arte → §3).
 * Si el producto no tiene arte, cae al bloque brand con el nombre.
 */
export function ProductTile({ src, alt, name }: ProductTileProps) {
  return (
    <div className="w-20 shrink-0 sm:w-24">
      <ProductImage
        src={src}
        alt={alt}
        name={name ?? alt}
        sizes="96px"
        aspectClassName="aspect-[4/5]"
        className="rounded-md"
        fallbackSize="sm"
      />
    </div>
  );
}

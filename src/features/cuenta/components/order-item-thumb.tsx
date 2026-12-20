import { ProductImage } from "@/components/ui/product-image";
import { buildCoverUrl } from "../../category-listing/lib/cover-url";
import type { AccountOrderItemDTO } from "../../../lib/account/dto/types";

/**
 * Miniatura de arte real en la lista de órdenes (S13): mismo ratio 4:5 de la
 * grilla y fallback brand con el nombre del juego. Nunca el logo de la tienda.
 */
export function OrderItemThumb({
  item,
  cloudName,
}: {
  item: AccountOrderItemDTO;
  cloudName: string | undefined;
}) {
  const src =
    item.imagePublicId !== null
      ? buildCoverUrl(cloudName, item.imagePublicId, item.imageVersion)
      : null;

  return (
    <ProductImage
      src={src}
      alt={item.productTitle}
      name={item.productTitle}
      width={item.imageWidth ?? 640}
      height={item.imageHeight ?? 800}
      sizes="96px"
      aspectClassName="aspect-[4/5]"
      fallbackSize="sm"
      className="w-16 shrink-0 sm:w-20"
    />
  );
}

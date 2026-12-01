import {
  getProductById,
  productDetailMocks,
} from "../../../../data/product-detail";
import type {
  Product,
  RelatedProduct,
} from "../../../../data/product-detail.types";
import { effectiveUnitPriceCentavos } from "./promotion-price";

function lowestAvailablePriceCentavos(product: Product): number {
  const prices = product.variants
    .filter((variant) => variant.stock === "available")
    .map((variant) =>
      effectiveUnitPriceCentavos(variant.precioCentavos, product.promotion),
    );
  if (prices.length === 0) {
    return 0;
  }
  return Math.min(...prices);
}

function toRelatedProduct(product: Product): RelatedProduct {
  return {
    id: product.id,
    name: product.name,
    category: product.category,
    imageSrc: product.tileSrc ?? product.imageSrc,
    imageAlt: product.tileAlt ?? product.imageAlt,
    imageWidth: 320,
    imageHeight: 320,
    fromPriceCentavos: lowestAvailablePriceCentavos(product),
  };
}

/** Relacionados: misma categoría, excluye el actual, una fila corta (≤6). */
export function getRelatedProducts(
  product: Product,
  limit = 6,
): RelatedProduct[] {
  return productDetailMocks.products
    .filter(
      (candidate) =>
        candidate.id !== product.id && candidate.category === product.category,
    )
    .slice(0, limit)
    .map(toRelatedProduct)
    .filter((item) => Boolean(getProductById(item.id)));
}

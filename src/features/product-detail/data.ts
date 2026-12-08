import "server-only";
import { connection } from "next/server";
import type {
  Product,
  RelatedProduct,
  Variant,
} from "../../../data/product-detail.types";
import { getPool } from "../../lib/db/pool";
import { INPUT_SCHEMA_INVALID, PRODUCT_NOT_FOUND } from "../../lib/errors/codes";
import { BusinessError } from "../../lib/errors/problem";
import { guardCatalogRead } from "../category-listing/lib/catalog-guard";
import { getRequestPriceContext } from "./lib/request-price-context";
import { resolveVariantPrices } from "./lib/request-prices";
import {
  queryProductShell,
  queryRelatedProducts,
  type ShellVariant,
} from "./lib/product-queries";

export type ProductDetailData = {
  product: Product;
  relatedProducts: RelatedProduct[];
};

function toVariant(
  shell: ShellVariant,
  priceByVariant: Map<string, { amount: string; currency: "BOB" | "USD" } | { code: string }>,
): Variant {
  const resolved = priceByVariant.get(shell.id);
  const base = {
    id: shell.id,
    name: shell.name,
    stock: shell.isAvailable ? ("available" as const) : ("out_of_stock" as const),
  };

  // input_schema inválido = no se sabe qué pedir al comprador: la variante no se puede elegir.
  if (shell.requiredFields === null) {
    return { ...base, price: null, priceErrorCode: INPUT_SCHEMA_INVALID };
  }
  if (resolved && "amount" in resolved) {
    return { ...base, price: resolved, requiredFields: shell.requiredFields };
  }
  return {
    ...base,
    price: null,
    priceErrorCode: resolved?.code,
    requiredFields: shell.requiredFields,
  };
}

/**
 * Detalle de producto para el request actual (rol + moneda). Lee cookies: solo bajo `<Suspense>`.
 * Producto inexistente/oculto → `PRODUCT_NOT_FOUND`.
 */
export async function loadProductDetail(slug: string): Promise<ProductDetailData> {
  // Por request y fuera del guard: sin esto Next ejecutaría las consultas en el prerender del build,
  // y el rechazo de `connection()` en prerender no es un fallo de catálogo.
  await connection();
  return guardCatalogRead(async () => {
    const db = getPool();
    const cloudName = process.env.CLOUDINARY_CLOUD_NAME;

    const found = await queryProductShell(db, slug, cloudName);
    if (!found) throw new BusinessError(PRODUCT_NOT_FOUND);
    const { shell, categoryId } = found;

    const context = await getRequestPriceContext();
    const results = await resolveVariantPrices(
      shell.variants.map((variant) => variant.id),
      context,
      db,
    );
    const priceByVariant = new Map(
      results.map((result) => [
        result.variantId,
        result.ok
          ? { amount: result.price.amount, currency: result.price.currency }
          : { code: result.code },
      ]),
    );

    const relatedProducts = await queryRelatedProducts(db, {
      productId: shell.id,
      categoryId,
      cloudName,
    });

    const product: Product = {
      id: shell.id,
      slug: shell.slug,
      name: shell.name,
      category: shell.categoryName ?? "",
      imageSrc: shell.imageSrc,
      imageAlt: shell.imageAlt,
      imageWidth: shell.imageWidth,
      imageHeight: shell.imageHeight,
      description: shell.description,
      howItWorks: shell.howItWorks,
      terms: shell.terms,
      variants: shell.variants.map((variant) => toVariant(variant, priceByVariant)),
      requiredFields: [],
    };
    return { product, relatedProducts };
  });
}

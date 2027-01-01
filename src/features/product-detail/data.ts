import "server-only";
import { connection } from "next/server";
import type {
  Product,
  RelatedProduct,
  Variant,
} from "../../../data/product-detail.types";
import { getPool } from "../../lib/db/pool";
import { logEvent } from "../../lib/log/app-log";
import { newCorrelationId } from "../../lib/errors/correlation";
import { sanitizeProductDescriptionHtml } from "../../lib/html/sanitize";
import { INPUT_SCHEMA_INVALID, PRODUCT_NOT_FOUND } from "../../lib/errors/codes";
import { BusinessError } from "../../lib/errors/problem";
import { guardCatalogRead } from "../category-listing/lib/catalog-guard";
import { categoryDisplayName } from "../category-listing/lib/category-labels";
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
    ...(shell.maxQuantity !== undefined ? { maxQuantity: shell.maxQuantity } : {}),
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
 * Convierte `products.description_html` en HTML seguro para render. Ante rechazo del
 * sanitizador (fail-closed) registra el evento y degrada a la descripción plana.
 */
export function sanitizeProductDescriptionForRender(
  raw: string | null,
  slug: string,
  logger: typeof logEvent = logEvent,
): string | null {
  if (raw === null || raw === "") return null;
  try {
    const result = sanitizeProductDescriptionHtml(raw);
    if (!result.ok) {
      logger("error", "product.description_html.render_error", {
        correlationId: newCorrelationId(),
        slug,
        reason: result.code,
      });
      return null;
    }
    return result.html === "" ? null : result.html;
  } catch {
    logger("error", "product.description_html.render_error", {
      correlationId: newCorrelationId(),
      slug,
      reason: "sanitize_exception",
    });
    return null;
  }
}

export type ProductContentHtmlField = "requirements_html" | "instructions_html";

/**
 * Sanea HTML de requisitos o instrucciones en render. Ante rechazo del sanitizador
 * (fail-closed) registra el evento y degrada al texto plano guardado en la columna legacy.
 */
export function sanitizeProductContentHtmlForRender(
  raw: string | null,
  slug: string,
  field: ProductContentHtmlField,
  logger: typeof logEvent = logEvent,
): string | null {
  if (raw === null || raw === "") return null;
  try {
    const result = sanitizeProductDescriptionHtml(raw);
    if (!result.ok) {
      logger("error", `product.${field}.render_error`, {
        correlationId: newCorrelationId(),
        slug,
        reason: result.code,
      });
      return null;
    }
    return result.html === "" ? null : result.html;
  } catch {
    logger("error", `product.${field}.render_error`, {
      correlationId: newCorrelationId(),
      slug,
      reason: "sanitize_exception",
    });
    return null;
  }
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
    const { shell, categoryIds } = found;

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
      categoryIds,
      cloudName,
    });

    const descriptionHtml = sanitizeProductDescriptionForRender(shell.descriptionHtml, shell.slug);
    const howItWorksHtml = sanitizeProductContentHtmlForRender(
      shell.howItWorksHtml,
      shell.slug,
      "instructions_html",
    );
    const termsHtml = sanitizeProductContentHtmlForRender(
      shell.termsHtml,
      shell.slug,
      "requirements_html",
    );

    const product: Product = {
      id: shell.id,
      slug: shell.slug,
      name: shell.name,
      category: shell.categoryName ? categoryDisplayName(shell.categoryName) : "",
      categoryImageSrc: shell.categoryImageUrl,
      imageSrc: shell.imageSrc,
      imageAlt: shell.imageAlt,
      imageWidth: shell.imageWidth,
      imageHeight: shell.imageHeight,
      description: shell.description,
      descriptionHtml,
      howItWorks: shell.howItWorks,
      howItWorksHtml,
      howItWorksTitle: shell.howItWorksTitle,
      terms: shell.terms,
      termsHtml,
      termsTitle: shell.termsTitle,
      variants: shell.variants.map((variant) => toVariant(variant, priceByVariant)),
      ...(shell.hideVariant ? { hideVariant: true } : {}),
      // `Product.requiredFields` no admite null en el tipo del contrato; `null` del shell
      // (schema inválido) deja cada variante no vendible con `priceErrorCode`.
      requiredFields: shell.requiredFields ?? [],
    };
    return { product, relatedProducts };
  });
}

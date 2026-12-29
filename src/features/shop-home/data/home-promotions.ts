import "server-only";
import { HOME_LIMITS } from "../../../../data/home-editable";
import type {
  HomeSection,
  PromoItem,
} from "../../../../data/home-editable.types";
import type { Queryable } from "../../../lib/db/queryable";
import { CATALOG_UNAVAILABLE } from "../../../lib/errors/codes";
import { newCorrelationId } from "../../../lib/errors/correlation";
import { BusinessError } from "../../../lib/errors/problem";
import type { logEvent } from "../../../lib/log/app-log";
import type { PriceRegion } from "../../../lib/currency/region-pricing";
import type { SessionDTO } from "../../../lib/session/types";
import {
  pickLowestDisplayPrice,
  resolveUnitPricesBatch,
  type BatchPriceResult,
} from "../../product-detail/lib/price-resolver";
import { resolvePromoBadge } from "../lib/product-badges";
import { safeLogMessage } from "./home-view-helpers";
import {
  queryFeaturedPromoProducts,
  queryPromoProductsByIds,
} from "./promo-products";
import type {
  HomeViewWarning,
  ResolvedDisplayPrice,
  ResolvedHomeSection,
  ResolvedPromoItem,
  ResolvedPromoProduct,
} from "./home-view-types";
import type { StoreCurrency } from "../../../lib/currency/store-currency";

function displayPriceFrom(
  results: readonly BatchPriceResult[],
): ResolvedDisplayPrice {
  const lowest = pickLowestDisplayPrice(results);
  if (!lowest.ok) return { ok: false, code: lowest.code };
  return {
    ok: true,
    amount: lowest.amount,
    currency: lowest.currency,
    isFrom: lowest.isFrom,
  };
}

export type PromotionsDeps = {
  db: Queryable;
  cloudName: string | undefined;
  session: SessionDTO | null;
  currency: StoreCurrency;
  region?: PriceRegion;
  bootstrap: boolean;
  logger: typeof logEvent;
  warnings: HomeViewWarning[];
  sectionIndex: number;
  /** Reloj inyectable para el badge «Nueva» (S3). */
  now?: Date;
};

export async function resolvePromotionsSection(
  section: Extract<HomeSection, { type: "promotions" }>,
  deps: PromotionsDeps,
): Promise<Extract<ResolvedHomeSection, { type: "promotions" }>> {
  const base = {
    type: "promotions" as const,
    visible: section.visible,
    title: section.title,
    subtitle: section.subtitle,
  };
  try {
    let entries: Array<{
      id: string;
      ribbon: string | null;
      product: ResolvedPromoProduct;
    }> = [];
    if (deps.bootstrap) {
      const products = await queryFeaturedPromoProducts(
        deps.db,
        deps.cloudName,
        HOME_LIMITS.maxPromoItems,
      );
      entries = products.map((product) => ({
        id: product.id,
        ribbon: null,
        product,
      }));
    } else {
      const items: PromoItem[] = section.items;
      const ids = [...new Set(items.map((item) => item.productId))];
      const products = await queryPromoProductsByIds(
        deps.db,
        ids,
        deps.cloudName,
      );
      const byId = new Map(products.map((product) => [product.id, product]));
      items.forEach((item, itemIndex) => {
        const product = byId.get(item.productId);
        if (!product) {
          deps.warnings.push({
            code: "PRODUCT_HIDDEN",
            path: `sections.${deps.sectionIndex}.items.${itemIndex}`,
          });
          return;
        }
        entries.push({ id: item.id, ribbon: item.ribbon, product });
      });
    }

    const variantIds = entries.flatMap((entry) => entry.product.variantIds);
    const priceResults =
      variantIds.length > 0
        ? await resolveUnitPricesBatch({
            variantIds,
            session: deps.session,
            currency: deps.currency,
            region: deps.region,
            db: deps.db,
          })
        : [];
    const priceByVariant = new Map(
      priceResults.map((result) => [result.variantId, result]),
    );

    // Ranking de badges automáticos (S3): puesto por unidades vendidas en los
    // últimos 30 días entre los productos visibles; sin ventas no hay puesto.
    const soldEntries = [...entries]
      .filter((entry) => (entry.product.sales30d ?? 0) > 0)
      .sort(
        (a, b) =>
          (b.product.sales30d ?? 0) - (a.product.sales30d ?? 0) ||
          a.product.name.localeCompare(b.product.name) ||
          a.product.id.localeCompare(b.product.id),
      );
    const rankByProductId = new Map(
      soldEntries.map((entry, rankIndex) => [entry.product.id, rankIndex + 1]),
    );
    const now = deps.now ?? new Date();

    const resolvedItems: ResolvedPromoItem[] = entries.map((entry, index) => {
      const results = entry.product.variantIds
        .map((variantId) => priceByVariant.get(variantId))
        .filter((result): result is BatchPriceResult => result !== undefined);
      const displayPrice = displayPriceFrom(results);
      if (!displayPrice.ok) {
        deps.warnings.push({
          code: "PRICE_ERROR",
          path: `sections.${deps.sectionIndex}.items.${index}.price`,
        });
      }
      return {
        id: entry.id,
        ribbon: entry.ribbon,
        badge: resolvePromoBadge({
          manualRibbon: entry.ribbon,
          createdAt: entry.product.createdAt ?? null,
          salesRank30d: rankByProductId.get(entry.product.id) ?? null,
          now,
        }),
        product: entry.product,
        displayPrice,
      };
    });

    return {
      ...base,
      status: "ok",
      errorCode: null,
      items: resolvedItems,
    };
  } catch (error) {
    const isDomainError = error instanceof BusinessError;
    if (!isDomainError) {
      deps.logger("error", "home.promotions.error", {
        correlationId: newCorrelationId(),
        message: safeLogMessage(error),
      });
    }
    deps.warnings.push({
      code: "PROMOTIONS_ERROR",
      path: `sections.${deps.sectionIndex}`,
    });
    return {
      ...base,
      status: "error",
      errorCode: isDomainError ? error.code : CATALOG_UNAVAILABLE,
      items: [],
    };
  }
}

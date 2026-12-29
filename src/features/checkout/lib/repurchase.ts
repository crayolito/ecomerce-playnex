import "server-only";
import type { Queryable } from "../../product-detail/lib/price-fx";
import { resolveUnitPricesBatch } from "../../product-detail/lib/price-resolver";
import { resolveProductCover, type CoverRow } from "../../category-listing/lib/cover-url";
import {
  PRODUCT_COVER_IMAGE_URL_SQL,
  PRODUCT_VISIBLE_SQL,
} from "../../category-listing/lib/product-category-sql";
import { buyerVariantVisibility } from "../../../lib/catalog/buyer-variant";
import type { PriceRegion } from "../../../lib/currency/region-pricing";
import { getSession } from "../../../lib/session/get-session";
import { SESSION_COOKIE_NAME, type SessionDTO } from "../../../lib/session/types";
import type { StoreCurrency } from "../../../lib/currency/store-currency";
import { CURRENCY_COOKIE } from "../../../lib/currency/store-currency";
import { resolveEffectiveCurrency } from "../../../lib/currency/effective-currency";
import { loadStoreCurrencyConfig } from "../../../lib/currency/store-currency-availability";
import type {
  RepurchaseLine,
  RepurchaseResponse,
} from "./repurchase-contract";

const COVER_FALLBACK = { width: 400, height: 300 };

type OrderItemRow = {
  variant_id: string;
  quantity: number;
  input_data: unknown;
};

type CatalogRow = CoverRow & {
  variant_id: string;
  variant_name: string;
  fulfillment_type: string;
  manual_fulfillment_type: string | null;
  product_id: string;
  product_title: string;
  category_image_url: string | null;
};

function readCookieValue(header: string | null, name: string): string | null {
  if (!header) return null;
  for (const part of header.split(";")) {
    const [rawKey, ...rest] = part.trim().split("=");
    if (rawKey === name) return rest.join("=").trim();
  }
  return null;
}

/**
 * Moneda efectiva para el display de recompra sin depender de `next/headers`
 * (el Route Handler recibe el `Request`, así también se prueba directo).
 */
export async function resolveRepurchaseCurrency(
  request: Request,
  db: Queryable,
): Promise<StoreCurrency> {
  const config = await loadStoreCurrencyConfig(db);
  const cookie = readCookieValue(request.headers.get("cookie"), CURRENCY_COOKIE);
  const effective = resolveEffectiveCurrency({
    cookie: cookie ?? undefined,
    country: null,
    adminDefault: config.adminDefault,
    sellable: config.sellable,
  });
  return effective ?? config.adminDefault;
}

/** Reads the session off the `Request`, like the currency above. Read-only: does not touch it. */
export function resolveRepurchaseSession(request: Request): Promise<SessionDTO | null> {
  const plaintext = readCookieValue(request.headers.get("cookie"), SESSION_COOKIE_NAME) || null;
  return getSession({ plaintext, touch: false });
}

function parseInputData(raw: unknown): Record<string, string> | null {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return null;
  const result: Record<string, string> = {};
  for (const [key, value] of Object.entries(raw)) {
    if (typeof value !== "string") return null;
    result[key] = value;
  }
  return result;
}

type Candidate = {
  variantId: string;
  quantity: number;
  inputData: Record<string, string>;
};

export async function readRepurchaseLines(
  db: Queryable,
  orderId: string,
  currency: StoreCurrency,
  buyer: { region?: PriceRegion; session?: SessionDTO | null } = {},
): Promise<RepurchaseResponse> {
  const rows = await db.query<OrderItemRow>(
    `SELECT variant_id, quantity, input_data
     FROM order_items
     WHERE order_id = $1
     ORDER BY created_at ASC, id ASC`,
    [orderId],
  );

  const candidates: Candidate[] = [];
  let skippedCount = 0;
  for (const row of rows.rows) {
    const inputData = parseInputData(row.input_data);
    if (
      typeof row.variant_id !== "string" ||
      !Number.isInteger(row.quantity) ||
      row.quantity < 1 ||
      inputData === null
    ) {
      skippedCount += 1;
      continue;
    }
    candidates.push({
      variantId: row.variant_id,
      quantity: row.quantity,
      inputData,
    });
  }
  if (candidates.length === 0) return { lines: [], skippedCount };

  const variantIds = [...new Set(candidates.map((candidate) => candidate.variantId))];
  const [catalog, prices] = await Promise.all([
    db.query<CatalogRow>(
      `SELECT v.id AS variant_id,
              v.name AS variant_name,
              v.fulfillment_type,
              p.manual_fulfillment_type,
              p.id AS product_id,
              p.title AS product_title,
              ${PRODUCT_COVER_IMAGE_URL_SQL} AS category_image_url,
              cover.public_id, cover.version, cover.width, cover.height
       FROM product_variants v
       JOIN products p
         ON p.id = v.product_id
        AND ${PRODUCT_VISIBLE_SQL}
       LEFT JOIN LATERAL (
         SELECT i.public_id, i.version, i.width, i.height
         FROM product_images i
         WHERE i.product_id = p.id
         ORDER BY i.is_cover DESC, i.position, i.created_at, i.id
         LIMIT 1
       ) cover ON true
       WHERE v.id = ANY($1::uuid[])
         AND v.deleted_at IS NULL
         AND v.is_enabled`,
      [variantIds],
    ),
    resolveUnitPricesBatch({
      variantIds,
      session: buyer.session ?? null,
      region: buyer.region,
      currency,
      db,
    }),
  ]);

  const catalogById = new Map(catalog.rows.map((row) => [row.variant_id, row]));
  const priceById = new Map(
    prices.filter((price) => price.ok).map((price) => [price.variantId, price.price]),
  );
  const cloudName = process.env.CLOUDINARY_CLOUD_NAME;
  const lines: RepurchaseLine[] = [];

  for (const candidate of candidates) {
    const product = catalogById.get(candidate.variantId);
    const price = priceById.get(candidate.variantId);
    if (!product || !price) {
      skippedCount += 1;
      continue;
    }
    const cover = resolveProductCover(product, cloudName, COVER_FALLBACK);
    lines.push({
      variantId: candidate.variantId,
      quantity: candidate.quantity,
      inputData: candidate.inputData,
      display: {
        productId: product.product_id,
        productTitle: product.product_title,
        variantName: product.variant_name,
        ...buyerVariantVisibility(product.manual_fulfillment_type, product.fulfillment_type),
        imageUrl: cover.src,
        unitPriceAmount: price.amount,
      },
    });
  }

  return { lines, skippedCount };
}

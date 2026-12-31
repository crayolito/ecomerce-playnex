import "server-only";
import { DEFAULT_HOME_CONTENT } from "../../../../data/home-editable";
import type { HomeContent } from "../../../../data/home-editable.types";
import type { LegalPageSlug, PublishedLegalLink } from "../../content-pages/data/legal-links";
import { resolveProductCover, type CoverRow } from "../../category-listing/lib/cover-url";
import {
  PRODUCT_COVER_IMAGE_URL_SQL,
  coverCategoryLateralJoinSql,
} from "../../category-listing/lib/product-category-sql";
import {
  pickLowestDisplayPrice,
  resolveUnitPricesBatch,
  type LowestDisplayPrice,
} from "../../product-detail/lib/price-resolver";
import { priceRegionForDefaultCurrency, type PriceRegion } from "../../../lib/currency/region-pricing";
import type { StoreCurrency } from "../../../lib/currency/store-currency";
import {
  loadStoreCurrencyConfig,
  type StoreCurrencyConfig,
} from "../../../lib/currency/store-currency-availability";
import { resolveEffectiveCurrency } from "../../../lib/currency/effective-currency";
import type { Queryable } from "../../../lib/db/queryable";
import { LEGAL_LINK_LABELS } from "../../../lib/html/constants";
import { evaluateLegalLinks } from "../../shop-home/data/legal";
import { contentHash } from "../../shop-home/content/canonical";
import { validateHomeContent } from "../../shop-home/content/validate";
import { getSupportContact } from "../../entrega/data/settings";
import type { SessionDTO } from "../../../lib/session/types";

export type HomeEditorVersion = {
  id: string;
  version: number;
  status: string;
  revision: number;
  changeKind: string;
  restoredFromVersion: number | null;
  createdBy: { id: string; email: string | null; name: string | null } | null;
  createdAt: string;
  publishedAt: string | null;
  contentHash: string | null;
  sections: string[];
};

export type HomeEditorCategory = {
  id: string;
  name: string;
  slug: string;
  status: string;
};

export type HomeEditorProduct = {
  id: string;
  title: string;
  slug: string;
  status: string;
  categoryName: string | null;
  isFeatured: boolean;
  isAvailable: boolean;
  image: { src: string; width: number; height: number };
  price: LowestDisplayPrice;
};

export type HomeEditorData = {
  draft: {
    id: string;
    version: number;
    revision: number;
    content: HomeContent;
    contentHash: string;
    updatedAt: string;
  } | null;
  published: {
    version: number;
    revision: number;
    publishedAt: string;
    contentHash: string | null;
  } | null;
  versions: HomeEditorVersion[];
  categories: HomeEditorCategory[];
  supportWhatsapp: string | null;
  legalWarning: string | null;
  missingLegalLinks: LegalPageSlug[];
  products: HomeEditorProduct[];
  currency: { label: StoreCurrency; sellable: StoreCurrency[] };
  cloudinaryCloudName: string | null;
  lastEditor: {
    userId: string;
    email: string | null;
    name: string | null;
    action: string;
    at: string;
  } | null;
  nextVersion: number;
};

type PageRow = { id: string; updated_at: string };
type VersionDbRow = {
  id: string;
  version: number;
  status: string;
  revision: number;
  change_kind: string;
  restored_from_version: number | null;
  schema_version: number;
  content: unknown;
  created_by: string | null;
  author_email: string | null;
  author_name: string | null;
  created_at: string;
  published_at: string | null;
};
type LastEditorRow = {
  user_id: string | null;
  email: string | null;
  name: string | null;
  action: string;
  at: string;
};
type ProductEditorRow = CoverRow & {
  id: string;
  title: string;
  slug: string;
  status: string;
  is_featured: boolean;
  category_name: string | null;
  category_image_url: string | null;
  variant_ids: string[] | null;
  is_available: boolean;
};

const EDITOR_IMAGE_FALLBACK = { width: 640, height: 480 } as const;

function versionSummary(raw: unknown): { hash: string | null; sections: string[] } {
  const parsed = validateHomeContent(raw);
  if (!parsed.ok) return { hash: null, sections: [] };
  return {
    hash: contentHash(parsed.value),
    sections: parsed.value.sections.map((section) => section.type),
  };
}

function promoProductIds(content: HomeContent): string[] {
  const promotions = content.sections.find(
    (section): section is Extract<HomeContent["sections"][number], { type: "promotions" }> =>
      section.type === "promotions",
  );
  if (!promotions) return [];
  return [...new Set(promotions.items.map((item) => item.productId))];
}

async function readProductsForEditor(
  db: Queryable,
  ids: readonly string[],
  currency: StoreCurrency,
  session: SessionDTO,
  region: PriceRegion,
): Promise<HomeEditorProduct[]> {
  if (ids.length === 0) return [];
  const result = await db.query<ProductEditorRow>(
    `SELECT p.id::text AS id, p.title, p.slug, p.status, p.is_featured,
            c.name AS category_name,
            ${PRODUCT_COVER_IMAGE_URL_SQL} AS category_image_url,
            COALESCE(array_agg(v.id::text ORDER BY v.position, v.created_at, v.id)
              FILTER (WHERE v.id IS NOT NULL), '{}') AS variant_ids,
            COALESCE(bool_or(COALESCE(a.is_available, false)), false) AS is_available,
            cover.public_id, cover.version, cover.width, cover.height
     FROM products p
     ${coverCategoryLateralJoinSql("c")}
     LEFT JOIN product_variants v ON v.product_id = p.id
       AND v.deleted_at IS NULL AND v.is_enabled
     LEFT JOIN v_variant_availability a ON a.variant_id = v.id
     LEFT JOIN LATERAL (
       SELECT i.public_id, i.version, i.width, i.height
       FROM product_images i
       WHERE i.product_id = p.id
       ORDER BY i.is_cover DESC, i.position, i.created_at, i.id
       LIMIT 1
     ) cover ON true
     WHERE p.id = ANY($1::uuid[]) AND p.deleted_at IS NULL
     GROUP BY p.id, c.id, c.name, cover.public_id, cover.version, cover.width, cover.height`,
    [ids],
  );
  const rowsById = new Map(result.rows.map((row) => [row.id, row]));
  const variantIds = result.rows.flatMap((row) => row.variant_ids ?? []);
  const priceResults = await resolveUnitPricesBatch({
    variantIds,
    session,
    currency,
    region,
    db,
  });
  const pricesByVariant = new Map(
    priceResults.map((price) => [price.variantId, price]),
  );

  const products: HomeEditorProduct[] = [];
  for (const id of ids) {
    const row = rowsById.get(id);
    if (!row) continue;
    const variantIdsForProduct = row.variant_ids ?? [];
    const productPrices = variantIdsForProduct
      .map((variantId) => pricesByVariant.get(variantId))
      .filter((price): price is NonNullable<typeof price> => price !== undefined);
    const cover = resolveProductCover(
      row,
      process.env.CLOUDINARY_CLOUD_NAME,
      EDITOR_IMAGE_FALLBACK,
    );
    products.push({
      id: row.id,
      title: row.title,
      slug: row.slug,
      status: row.status,
      categoryName: row.category_name,
      isFeatured: row.is_featured,
      isAvailable: row.is_available,
      image: { src: cover.src, width: cover.width, height: cover.height },
      price: pickLowestDisplayPrice(productPrices),
    });
  }
  return products;
}

function buildPublishedLegalLinks(rows: readonly { slug: string }[]): PublishedLegalLink[] {
  const links: PublishedLegalLink[] = [];
  for (const row of rows) {
    if (row.slug !== "terminos" && row.slug !== "privacidad") continue;
    const slug: LegalPageSlug = row.slug;
    links.push({ slug, label: LEGAL_LINK_LABELS[slug], href: `/${slug}` });
  }
  return links;
}

export async function readHomeEditorData(
  db: Queryable,
  options: { session: SessionDTO },
): Promise<HomeEditorData> {
  const pageResult = await db.query<PageRow>(
    `SELECT id::text AS id, updated_at::text AS updated_at
     FROM storefront_pages WHERE slug = 'home'`,
  );
  const page = pageResult.rows[0] ?? null;

  const versionsResult = page
    ? await db.query<VersionDbRow>(
        `SELECT v.id::text AS id, v.version, v.status, v.revision, v.change_kind,
                v.restored_from_version, v.schema_version, v.content,
                v.created_by::text AS created_by,
                u.email::text AS author_email, u.full_name AS author_name,
                v.created_at::text AS created_at, v.published_at::text AS published_at
         FROM page_versions v
         LEFT JOIN users u ON u.id = v.created_by
         WHERE v.page_id = $1::uuid
         ORDER BY v.version DESC`,
        [page.id],
      )
    : { rows: [] as VersionDbRow[] };

  const versions = versionsResult.rows.map((row): HomeEditorVersion => {
    const summary = versionSummary(row.content);
    return {
      id: row.id,
      version: row.version,
      status: row.status,
      revision: row.revision,
      changeKind: row.change_kind,
      restoredFromVersion: row.restored_from_version,
      createdBy: row.created_by
        ? { id: row.created_by, email: row.author_email, name: row.author_name }
        : null,
      createdAt: row.created_at,
      publishedAt: row.published_at,
      contentHash: summary.hash,
      sections: summary.sections,
    };
  });

  const draftRow = versionsResult.rows.find((row) => row.status === "draft") ?? null;
  const publishedRow =
    versionsResult.rows.find((row) => row.status === "published") ?? null;

  let draftContent: HomeContent = DEFAULT_HOME_CONTENT;
  if (draftRow) {
    const parsed = validateHomeContent(draftRow.content);
    if (parsed.ok) draftContent = parsed.value;
  }

  const publishedSummary = publishedRow ? versionSummary(publishedRow.content) : null;

  const categoriesResult = await db.query<HomeEditorCategory>(
    `SELECT id::text AS id, name, slug, status
     FROM categories
     WHERE deleted_at IS NULL
     ORDER BY position, lower(name), id`,
  );

  const [support, lastEditorResult, legalResult, currencyConfig] = await Promise.all([
    getSupportContact(db),
    page
      ? db.query<LastEditorRow>(
          `SELECT a.actor_user_id::text AS user_id,
                  u.email::text AS email, u.full_name AS name,
                  a.action, a.created_at::text AS at
           FROM audit_log a
           LEFT JOIN users u ON u.id = a.actor_user_id
           WHERE a.entity_type = 'storefront_page' AND a.entity_id = $1
             AND a.action IN ('home.draft_save', 'home.publish', 'home.restore', 'home.promo_toggle')
           ORDER BY a.created_at DESC, a.id DESC
           LIMIT 1`,
          [page.id],
        )
      : Promise.resolve({ rows: [] as LastEditorRow[] }),
    db.query<{ slug: string }>(
      `SELECT slug FROM content_pages
       WHERE slug IN ('terminos', 'privacidad') AND status = 'published'
       ORDER BY slug`,
    ),
    loadStoreCurrencyConfig(db),
  ]);

  const legalState = evaluateLegalLinks(buildPublishedLegalLinks(legalResult.rows));
  const effectiveCurrency =
    resolveEffectiveCurrency({
      cookie: null,
      country: null,
      adminDefault: currencyConfig.adminDefault,
      sellable: currencyConfig.sellable,
    }) ?? currencyConfig.adminDefault;

  const products = await readProductsForEditor(
    db,
    promoProductIds(draftContent),
    effectiveCurrency,
    options.session,
    priceRegionForDefaultCurrency(currencyConfig.adminDefault),
  );

  const lastEditorRow = lastEditorResult.rows[0];

  return {
    draft: draftRow
      ? {
          id: draftRow.id,
          version: draftRow.version,
          revision: draftRow.revision,
          content: draftContent,
          contentHash: contentHash(draftContent),
          updatedAt: page?.updated_at ?? draftRow.created_at,
        }
      : null,
    published: publishedRow
      ? {
          version: publishedRow.version,
          revision: publishedRow.revision,
          publishedAt: publishedRow.published_at ?? publishedRow.created_at,
          contentHash: publishedSummary?.hash ?? null,
        }
      : null,
    versions,
    categories: categoriesResult.rows,
    supportWhatsapp: support.whatsapp,
    legalWarning: legalState.warning,
    missingLegalLinks: legalState.missing,
    products,
    currency: {
      label: effectiveCurrency,
      sellable: [...(currencyConfig as StoreCurrencyConfig).sellable],
    },
    cloudinaryCloudName: process.env.CLOUDINARY_CLOUD_NAME ?? null,
    lastEditor: lastEditorRow
      ? {
          userId: lastEditorRow.user_id ?? "",
          email: lastEditorRow.email,
          name: lastEditorRow.name,
          action: lastEditorRow.action,
          at: lastEditorRow.at,
        }
      : null,
    nextVersion:
      versionsResult.rows.reduce((max, row) => Math.max(max, row.version), 0) + 1,
  };
}

/** Ids de Ofertas destacadas ya publicadas (máx. HOME_LIMITS.maxPromoItems). */
export async function readHomePromoProductIds(db: Queryable): Promise<string[]> {
  const result = await db.query<{ content: unknown }>(
    `SELECT v.content
     FROM page_versions v
     JOIN storefront_pages p ON p.id = v.page_id
     WHERE p.slug = 'home' AND v.status = 'published'
     LIMIT 1`,
  );
  const raw = result.rows[0]?.content;
  if (raw === undefined) return [];
  const parsed = validateHomeContent(raw);
  if (!parsed.ok) return [];
  return promoProductIds(parsed.value);
}

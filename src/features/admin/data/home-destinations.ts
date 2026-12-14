import "server-only";
import { PAGE_FIXED_MAP } from "../../../../data/home-editable";
import type { Destination, HomeContent } from "../../../../data/home-editable.types";
import type { Queryable } from "../../../lib/db/queryable";
import { logEvent } from "../../../lib/log/app-log";
import { AdminValidationError } from "./admin-mutation";
import { HOME_INVALID } from "../../../lib/errors/codes";

/**
 * Validación de referencias del contenido del home dentro de la TX de guardado
 * (specs/home-editable D4/T-19): las referencias a borrados/inexistentes o a
 * páginas no publicadas son 422 `HOME_INVALID` con `fields`; las referencias a
 * productos/categorías ocultos se permiten y se registran como aviso (el render
 * los oculta, nunca rompe el guardado).
 */

export type HomeReference = {
  path: string;
  productId?: string;
  categoryId?: string;
  pageSlug?: string;
};

export function collectHomeReferences(content: HomeContent): HomeReference[] {
  const refs: HomeReference[] = [];
  const fromDestination = (path: string, destination: Destination) => {
    if (destination.type === "product") {
      refs.push({ path, productId: destination.productId });
    } else if (destination.type === "category") {
      refs.push({ path, categoryId: destination.categoryId });
    } else if (destination.type === "page") {
      const fixed = Object.prototype.hasOwnProperty.call(
        PAGE_FIXED_MAP,
        destination.page,
      );
      if (!fixed) refs.push({ path, pageSlug: destination.page });
    }
  };

  content.sections.forEach((section, sIdx) => {
    if (section.type === "hero") {
      section.slides.forEach((slide, slIdx) => {
        fromDestination(
          `sections.${sIdx}.slides.${slIdx}.destination`,
          slide.destination,
        );
      });
    } else if (section.type === "promotions") {
      section.items.forEach((item, iIdx) => {
        refs.push({
          path: `sections.${sIdx}.items.${iIdx}.productId`,
          productId: item.productId,
        });
      });
    }
  });

  content.chrome.header.menu.forEach((link, idx) => {
    fromDestination(`chrome.header.menu.${idx}.destination`, link.destination);
  });
  if (content.chrome.header.promo) {
    fromDestination(
      "chrome.header.promo.destination",
      content.chrome.header.promo.destination,
    );
  }
  content.chrome.header.categories.items.forEach((item, idx) => {
    refs.push({
      path: `chrome.header.categories.items.${idx}.categoryId`,
      categoryId: item.categoryId,
    });
  });
  content.chrome.footer.groups.forEach((group, gIdx) => {
    group.links.forEach((link, lIdx) => {
      fromDestination(
        `chrome.footer.groups.${gIdx}.links.${lIdx}.destination`,
        link.destination,
      );
    });
  });
  return refs;
}

type ProductRefRow = { id: string; status: string; deleted_at: Date | null };
type CategoryRefRow = { id: string; status: string; deleted_at: Date | null };
type PageRefRow = { slug: string; status: string };

export type ValidateHomeReferencesOptions = {
  logger?: typeof logEvent;
};

export async function validateHomeReferences(
  db: Queryable,
  content: HomeContent,
  options: ValidateHomeReferencesOptions = {},
): Promise<void> {
  const refs = collectHomeReferences(content);
  const fields: Record<string, string[]> = {};
  const addIssue = (path: string, code: string) => {
    (fields[path] ??= []).push(code);
  };

  const productIds = [...new Set(refs.flatMap((r) => (r.productId ? [r.productId] : [])))];
  const categoryIds = [...new Set(refs.flatMap((r) => (r.categoryId ? [r.categoryId] : [])))];
  const pageSlugs = [...new Set(refs.flatMap((r) => (r.pageSlug ? [r.pageSlug] : [])))];

  const products = new Map<string, ProductRefRow>();
  if (productIds.length > 0) {
    const result = await db.query<ProductRefRow>(
      `SELECT id::text AS id, status, deleted_at FROM products WHERE id = ANY($1::uuid[])`,
      [productIds],
    );
    for (const row of result.rows) products.set(row.id, row);
  }

  const categories = new Map<string, CategoryRefRow>();
  if (categoryIds.length > 0) {
    const result = await db.query<CategoryRefRow>(
      `SELECT id::text AS id, status, deleted_at FROM categories WHERE id = ANY($1::uuid[])`,
      [categoryIds],
    );
    for (const row of result.rows) categories.set(row.id, row);
  }

  const pages = new Map<string, PageRefRow>();
  if (pageSlugs.length > 0) {
    const result = await db.query<PageRefRow>(
      `SELECT slug, status FROM content_pages WHERE slug = ANY($1::text[])`,
      [pageSlugs],
    );
    for (const row of result.rows) pages.set(row.slug, row);
  }

  const logger = options.logger ?? logEvent;
  const hiddenWarnings: Array<{ path: string; kind: "product" | "category" }> = [];

  for (const ref of refs) {
    if (ref.productId) {
      const row = products.get(ref.productId);
      if (!row) addIssue(ref.path, "DESTINATION_NOT_FOUND");
      else if (row.deleted_at !== null) addIssue(ref.path, "DESTINATION_DELETED");
      else if (row.status !== "active") {
        hiddenWarnings.push({ path: ref.path, kind: "product" });
      }
    } else if (ref.categoryId) {
      const row = categories.get(ref.categoryId);
      if (!row) addIssue(ref.path, "DESTINATION_NOT_FOUND");
      else if (row.deleted_at !== null) addIssue(ref.path, "DESTINATION_DELETED");
      else if (row.status !== "active") {
        hiddenWarnings.push({ path: ref.path, kind: "category" });
      }
    } else if (ref.pageSlug) {
      const row = pages.get(ref.pageSlug);
      if (!row) addIssue(ref.path, "PAGE_NOT_FOUND");
      else if (row.status !== "published") addIssue(ref.path, "PAGE_NOT_PUBLISHED");
    }
  }

  for (const warning of hiddenWarnings) {
    logger("warn", "home.destination.hidden", {
      path: warning.path,
      kind: warning.kind,
    });
  }

  if (Object.keys(fields).length > 0) {
    throw new AdminValidationError(fields, HOME_INVALID);
  }
}

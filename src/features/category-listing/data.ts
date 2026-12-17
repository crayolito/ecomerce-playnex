import "server-only";
import { connection } from "next/server";
import { getPool } from "../../lib/db/pool";
import { CATEGORY_NOT_FOUND } from "../../lib/errors/codes";
import { BusinessError } from "../../lib/errors/problem";
import { guardCatalogRead } from "./lib/catalog-guard";
import {
  queryActiveCategories,
  queryCatalogPage,
  queryCatalogSearch,
  queryCategoryBySlug,
  type CatalogCategory,
  type CatalogPage,
  type CatalogSearchResult,
} from "./lib/catalog-queries";

/** DAL de listados: sin importes (los resuelve PriceSlot) y sin caché de datos por request. */

/**
 * Lecturas por request: `connection()` saca la consulta del prerender (cacheComponents). Sin esto
 * Next la ejecutaría en el build y congelaría el catálogo en el HTML estático.
 */
async function dynamicRead<T>(read: () => Promise<T>): Promise<T> {
  // Fuera del guard: en prerender `connection()` rechaza a propósito y no es un fallo de catálogo.
  await connection();
  return guardCatalogRead(read);
}

function cloudName(): string | undefined {
  return process.env.CLOUDINARY_CLOUD_NAME;
}

export function loadCatalogPage(input: {
  page: number;
  categorySlug?: string | null;
  q?: string | null;
  featuredOnly?: boolean;
  pageSize?: number;
}): Promise<CatalogPage> {
  return dynamicRead(() => queryCatalogPage(getPool(), { ...input, cloudName: cloudName() }));
}

export function loadCatalogSearch(input: {
  q: string;
  limit?: number;
}): Promise<CatalogSearchResult> {
  return dynamicRead(() => queryCatalogSearch(getPool(), { ...input, cloudName: cloudName() }));
}

export function loadActiveCategories(): Promise<CatalogCategory[]> {
  return dynamicRead(() => queryActiveCategories(getPool()));
}

/** Slug inválido, oculto o borrado → `CATEGORY_NOT_FOUND` (la página responde 404). */
export function loadCategoryOrThrow(slug: string): Promise<CatalogCategory> {
  return dynamicRead(async () => {
    const category = await queryCategoryBySlug(getPool(), slug);
    if (!category) throw new BusinessError(CATEGORY_NOT_FOUND);
    return category;
  });
}

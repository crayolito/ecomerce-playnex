import { z } from "zod";
import { BusinessError } from "../../../lib/errors/problem";
import { PROVIDER_ACCOUNT_NOT_FOUND } from "../../../lib/errors/codes";
import { runAdminRead, type ActionResult, type AdminDeps } from "../../admin/data";
import { getProviderAccount, type ProviderAccount } from "../data/provider-accounts";
import { listProviderCategories, type ProviderCategoryRow } from "../data/provider-categories";
import {
  listProviderCatalog,
  loadProviderCatalogSummary,
  type ProviderCatalogFilters,
  type ProviderCatalogPage,
  type ProviderStockFilter,
  type ProviderValidationFilter,
} from "../data/provider-catalog";
import {
  lastOkSyncAt,
  listRecentSyncRuns,
  type ProviderSyncRun,
} from "../data/provider-sync-runs";
import {
  listLinkableProductVariants,
  listLinkedProviderVariants,
  type LinkableProductVariant,
  type LinkedProviderVariant,
} from "../data/provider-link";

/**
 * Lectura de `/admin/proveedores/[provider]` (AC-PAN). Los filtros llegan del
 * query string **sin validar**: los normaliza este caso de uso antes de tocar SQL.
 */

const stockValues = new Set<ProviderStockFilter>(["all", "in", "out"]);
const validationValues = new Set<ProviderValidationFilter>(["all", "valid", "invalid", "pending"]);
const numericFilter = z.string().regex(/^\d{1,10}(\.\d{1,4})?$/);

export type ProviderDetailFilters = ProviderCatalogFilters & { tab: "resumen" | "catalogo" | "vinculacion" | "historial" };

const TABS = new Set<ProviderDetailFilters["tab"]>(["resumen", "catalogo", "vinculacion", "historial"]);

/** Normaliza el query string: valores inválidos caen al default, nunca a un error 500. */
export function normalizeProviderFilters(
  raw: Record<string, string | string[] | undefined>,
): ProviderDetailFilters {
  const first = (value: string | string[] | undefined): string | null => {
    const candidate = Array.isArray(value) ? value[0] : value;
    return candidate && candidate.trim() ? candidate.trim() : null;
  };
  const tabRaw = first(raw.tab);
  const stockRaw = first(raw.stock);
  const validationRaw = first(raw.validation);
  const minPrice = first(raw.minPrice);
  const maxPrice = first(raw.maxPrice);
  return {
    tab: tabRaw && TABS.has(tabRaw as ProviderDetailFilters["tab"])
      ? (tabRaw as ProviderDetailFilters["tab"])
      : "resumen",
    categoryExternalId: first(raw.category),
    search: first(raw.q),
    minPrice: minPrice && numericFilter.safeParse(minPrice).success ? minPrice : null,
    maxPrice: maxPrice && numericFilter.safeParse(maxPrice).success ? maxPrice : null,
    stock: stockRaw && stockValues.has(stockRaw as ProviderStockFilter) ? (stockRaw as ProviderStockFilter) : "all",
    validation:
      validationRaw && validationValues.has(validationRaw as ProviderValidationFilter)
        ? (validationRaw as ProviderValidationFilter)
        : "all",
    cursor: first(raw.cursor),
  };
}

export type ProviderDetailView = {
  account: ProviderAccount;
  categories: ProviderCategoryRow[];
  /** Categorías locales (select del import: AC-CAT-3, obligatoria al confirmar). */
  localCategories: Array<{ id: string; name: string }>;
  summary: { total: number; valid: number; invalid: number; pending: number; linked: number };
  catalog: ProviderCatalogPage;
  runs: ProviderSyncRun[];
  /** Última corrida ok: la pantalla marca "sync vencido" con el intervalo. */
  lastOkSyncAt: string | null;
  /** Variantes locales vinculables (AC-LINK-1: sin vínculo vigente). */
  linkable: LinkableProductVariant[];
  /** Vínculos vigentes del proveedor (AC-LINK-2: desvincular con aviso). */
  linked: LinkedProviderVariant[];
  filters: ProviderDetailFilters;
  /** `true` si el proveedor es de créditos: la pantalla cambia de moneda y columnas. */
  credits: boolean;
};

export async function getProviderDetail(
  deps: AdminDeps,
  provider: string,
  filters: ProviderDetailFilters,
): Promise<ActionResult<ProviderDetailView>> {
  return runAdminRead(deps, "providers.detail", async (db) => {
    const account = await getProviderAccount(db, provider);
    if (!account) throw new BusinessError(PROVIDER_ACCOUNT_NOT_FOUND);

    // Presupuesto AC-CAT-2: 9 queries fijas por página, independientes del tamaño del catálogo.
    const [categories, summary, catalog, runs, linkable, linked, localCategories, lastOk] = await Promise.all([
      listProviderCategories(db, provider),
      loadProviderCatalogSummary(db, provider),
      listProviderCatalog(db, provider, filters),
      listRecentSyncRuns(db, provider, 20),
      listLinkableProductVariants(db, 100),
      listLinkedProviderVariants(db, provider),
      db.query<{ id: string; name: string }>(
        `SELECT id, name FROM categories WHERE deleted_at IS NULL ORDER BY name LIMIT 500`,
      ),
      lastOkSyncAt(db, provider),
    ]);

    return {
      account,
      categories,
      localCategories: localCategories.rows,
      summary,
      catalog,
      runs,
      lastOkSyncAt: lastOk === null ? null : lastOk.toISOString(),
      linkable,
      linked,
      filters,
      credits: account.costCurrency === "CREDITS",
    };
  });
}

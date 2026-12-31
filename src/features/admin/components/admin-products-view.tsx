"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useState, useTransition } from "react";
import { AlertModal } from "@/components/alert-modal";
import { toast } from "@/components/toast";
import { defaultTitleForCode } from "@/lib/errors/codes";
import { toggleHomePromoProduct } from "../actions/home";
import { deleteProductAction, updateProductAction } from "../actions/product-actions";
import type { AdminPage, CategoryOptionDTO, ProductRowDTO } from "../data/catalog-admin-ops";
import { ADMIN_CTA_CLASS, ADMIN_PAGE_CLASS, ADMIN_SECONDARY_CTA_CLASS } from "../lib/admin-ui";
import { ConfigAlert } from "./admin-config-cards";
import { AdminProductFilters, type ProductFilters } from "./admin-product-filters";
import { AdminProductsTable } from "./admin-product-table";

function errorLine(error: { code: string; correlationId: string }): string {
  return `${error.code}: ${defaultTitleForCode(error.code)} · ref. ${error.correlationId}`;
}

/**
 * AC-PROD-01..13 — listado real con filtros server-side (URL), paginación offset,
 * alta/edición en páginas dedicadas (`/admin/productos/nuevo` y `/admin/productos/[id]`)
 * y archivo con confirmación. Columna Stock agregada; sin precio, proveedor, SKU ni
 * acciones masivas (D2/D3). El enlace de vuelta conserva filtros, búsqueda y página.
 */
export function AdminProductsView({
  initial,
  categories,
  filters,
  homeFeaturedIds,
}: {
  initial: AdminPage<ProductRowDTO>;
  categories: CategoryOptionDTO[];
  filters: ProductFilters;
  homeFeaturedIds: readonly string[];
  cloudName?: string | null;
}) {
  const router = useRouter();
  const [deleteTarget, setDeleteTarget] = useState<ProductRowDTO | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const featuredIds = homeFeaturedIds;

  const listQuery = useCallback((next: ProductFilters, page: number) => {
    const params = new URLSearchParams();
    if (next.q.trim() !== "") params.set("q", next.q.trim());
    if (next.status !== "") params.set("status", next.status);
    if (next.category !== "" && next.category !== "all") params.set("category", next.category);
    if (page > 1) params.set("page", String(page));
    return params.toString();
  }, []);

  const pushList = useCallback(
    (next: ProductFilters, page: number) => {
      const query = listQuery(next, page);
      router.push(query === "" ? "/admin/productos" : `/admin/productos?${query}`);
    },
    [listQuery, router],
  );

  const currentQuery = listQuery(filters, initial.page);
  const dedicatedHref = useCallback(
    (path: string) =>
      currentQuery === ""
        ? path
        : `${path}?volver=${encodeURIComponent(`/admin/productos?${currentQuery}`)}`,
    [currentQuery],
  );

  const confirmDelete = () => {
    if (!deleteTarget) return;
    startTransition(async () => {
      const result = await deleteProductAction({ id: deleteTarget.id });
      if (!result.ok) {
        setActionError(errorLine(result.error));
        setDeleteTarget(null);
        return;
      }
      toast.success("Producto archivado");
      setDeleteTarget(null);
      router.refresh();
    });
  };

  const toggleHomeOffer = (row: ProductRowDTO) => {
    if (pending) return;
    const featured = !featuredIds.includes(row.id);
    startTransition(async () => {
      const result = await toggleHomePromoProduct({ productId: row.id, featured });
      if (!result.ok) {
        setActionError(errorLine(result.error));
        return;
      }
      setActionError(null);
      toast.success(featured ? "Agregado a ofertas del home" : "Sacado de ofertas del home");
      router.refresh();
    });
  };

  const saveCategories = (row: ProductRowDTO, categoryIds: string[]) => {
    if (pending) return;
    startTransition(async () => {
      const result = await updateProductAction({ id: row.id, categoryIds });
      if (!result.ok) {
        setActionError(errorLine(result.error));
        return;
      }
      setActionError(null);
      toast.success("Categorías actualizadas");
      router.refresh();
    });
  };

  return (
    <main data-testid="admin-products" className={ADMIN_PAGE_CLASS}>
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight text-text sm:text-3xl">Productos</h1>
          <p className="text-sm text-muted tabular-nums">
            {initial.total} producto(s) · página {initial.page} de {initial.totalPages}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link href="/admin/categorias" className={ADMIN_SECONDARY_CTA_CLASS}>
            Categorías
          </Link>
          <Link href={dedicatedHref("/admin/productos/nuevo")} className={ADMIN_CTA_CLASS}>
            Nuevo producto
          </Link>
        </div>
      </header>

      {actionError ? <ConfigAlert tone="error">{actionError}</ConfigAlert> : null}

      <AdminProductFilters
        initial={filters}
        categories={categories}
        onApply={(next) => pushList(next, 1)}
      />

      {initial.items.length > 0 ? (
        <>
          <AdminProductsTable
            items={initial.items}
            categories={categories}
            editHref={(row) => dedicatedHref(`/admin/productos/${row.id}`)}
            onArchive={(row) => setDeleteTarget(row)}
            homeFeaturedIds={featuredIds}
            onToggleHomeOffer={toggleHomeOffer}
            onSaveCategories={saveCategories}
            pending={pending}
          />
          <div className="flex flex-wrap items-center justify-end gap-2">
            <button
              type="button"
              disabled={initial.page <= 1}
              onClick={() => pushList(filters, initial.page - 1)}
              className={ADMIN_SECONDARY_CTA_CLASS}
            >
              Anterior
            </button>
            <button
              type="button"
              disabled={initial.page >= initial.totalPages}
              onClick={() => pushList(filters, initial.page + 1)}
              className={ADMIN_SECONDARY_CTA_CLASS}
            >
              Siguiente
            </button>
          </div>
        </>
      ) : (
        <p className="rounded-xl bg-surface px-5 py-10 text-center text-sm text-muted shadow-elevate-sm">
          No hay productos con estos filtros.
        </p>
      )}

      <AlertModal
        open={deleteTarget !== null}
        title="Archivar producto"
        description={`Se archiva “${deleteTarget?.title ?? ""}” (soft-delete). No se borra en duro ni afecta a otros productos.`}
        confirmLabel="Archivar"
        onCancel={() => setDeleteTarget(null)}
        onConfirm={confirmDelete}
      />
      {pending ? <p role="status" aria-live="polite" className="sr-only">Archivando…</p> : null}
    </main>
  );
}

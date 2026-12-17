"use client";

import { useRouter } from "next/navigation";
import { useCallback, useState, useTransition } from "react";
import { AlertModal } from "@/components/alert-modal";
import { toast } from "@/components/toast";
import { defaultTitleForCode } from "@/lib/errors/codes";
import { deleteProductAction } from "../actions/product-actions";
import type { AdminPage, CategoryRowDTO, ProductRowDTO } from "../data/catalog-admin-ops";
import { ADMIN_CTA_CLASS, ADMIN_PAGE_CLASS, ADMIN_SECONDARY_CTA_CLASS } from "../lib/admin-ui";
import { AdminCategoryManager } from "./admin-category-manager";
import { ConfigAlert } from "./admin-config-cards";
import { AdminProductDrawer } from "./admin-product-drawer";
import { AdminProductFilters, type ProductFilters } from "./admin-product-filters";
import { AdminProductsTable } from "./admin-product-table";

type Drawer = { row: ProductRowDTO | null } | null;

function errorLine(error: { code: string; correlationId: string }): string {
  return `${error.code}: ${defaultTitleForCode(error.code)} · ref. ${error.correlationId}`;
}

/**
 * AC-PROD-01..13 — listado real con filtros server-side (URL), paginación offset,
 * alta/edición en drawer y archivo con confirmación. Sin precio, proveedor, SKU,
 * stock ni acciones masivas (D2/D3).
 */
export function AdminProductsView({
  initial,
  categoryPage,
  filters,
  cloudName,
}: {
  initial: AdminPage<ProductRowDTO>;
  categoryPage: AdminPage<CategoryRowDTO> | null;
  filters: ProductFilters;
  cloudName: string | null;
}) {
  const router = useRouter();
  const categories = categoryPage?.items ?? [];
  const [drawer, setDrawer] = useState<Drawer>(null);
  const [showCategories, setShowCategories] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<ProductRowDTO | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const pushList = useCallback(
    (next: ProductFilters, page: number) => {
      const params = new URLSearchParams();
      if (next.q.trim() !== "") params.set("q", next.q.trim());
      if (next.status !== "") params.set("status", next.status);
      if (next.category !== "" && next.category !== "all") params.set("category", next.category);
      if (page > 1) params.set("page", String(page));
      const query = params.toString();
      router.push(query === "" ? "/admin/productos" : `/admin/productos?${query}`);
    },
    [router],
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
          <button type="button" onClick={() => setShowCategories(true)} className={ADMIN_SECONDARY_CTA_CLASS} disabled={categoryPage === null}>
            Categorías
          </button>
          <button type="button" onClick={() => setDrawer({ row: null })} className={ADMIN_CTA_CLASS}>
            Nuevo producto
          </button>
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
            onEdit={(row) => setDrawer({ row })}
            onArchive={(row) => setDeleteTarget(row)}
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
        <p className="rounded-xl border border-surface bg-surface px-3 py-8 text-center text-sm text-muted">
          No hay productos con estos filtros.
        </p>
      )}

      {showCategories && categoryPage !== null ? (
        <AdminCategoryManager
          initial={categoryPage}
          onClose={() => {
            setShowCategories(false);
            router.refresh();
          }}
        />
      ) : null}

      {drawer ? (
        <AdminProductDrawer
          key={drawer.row?.id ?? "create"}
          row={drawer.row}
          categories={categories}
          cloudName={cloudName}
          onClose={() => setDrawer(null)}
          onSaved={(message) => {
            toast.success(message);
            setDrawer(null);
            router.refresh();
          }}
          onCreated={(message) => {
            toast.success(message);
            router.refresh();
          }}
        />
      ) : null}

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

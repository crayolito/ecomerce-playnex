"use client";

import type { ColumnDef } from "@tanstack/react-table";
import Image from "next/image";
import { useCallback, useMemo, useState } from "react";
import { AlertModal } from "@/components/alert-modal";
import { toast } from "@/components/toast";
import { formatVariantPrice } from "@/features/product-detail/lib/format-variant-price";
import {
  adminMocks,
  productEstadoLabel,
  supplierNameById,
} from "../../../../data/admin";
import type {
  AdminProductEstado,
  AdminProductRow,
} from "../../../../data/admin.types";
import { arrIncludesSome } from "../lib/facet-filter";
import {
  ADMIN_CTA_CLASS,
  ADMIN_INPUT_CLASS,
  ADMIN_PAGE_CLASS,
  ADMIN_SECONDARY_CTA_CLASS,
} from "../lib/admin-ui";
import { AdminDrawer } from "./admin-drawer";
import { ProductEstadoBadge } from "./admin-estado-badge";
import { DataTable } from "./data-table";

type ProductFormState = {
  id: string | null;
  name: string;
  category: string;
  imageSrc: string;
  imageAlt: string;
  variantCount: number;
  precioBaseCentavos: number;
  estado: AdminProductEstado;
  supplierId: string | null;
};

const EMPTY_FORM: ProductFormState = {
  id: null,
  name: "",
  category: "",
  imageSrc: "/placeholders/product-gift.svg",
  imageAlt: "Producto",
  variantCount: 1,
  precioBaseCentavos: 1000,
  estado: "borrador",
  supplierId: null,
};

const ESTADOS: AdminProductEstado[] = ["activo", "borrador", "agotado"];

export function AdminProductsView() {
  const [rows, setRows] = useState<AdminProductRow[]>(() => [
    ...adminMocks.products,
  ]);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [form, setForm] = useState<ProductFormState>(EMPTY_FORM);
  const [pendingDeleteIds, setPendingDeleteIds] = useState<string[] | null>(
    null,
  );

  const categories = useMemo(() => {
    const set = new Set(rows.map((r) => r.category));
    return [...set].sort();
  }, [rows]);

  const openCreate = useCallback(() => {
    setForm(EMPTY_FORM);
    setDrawerOpen(true);
  }, []);

  const openEdit = useCallback((row: AdminProductRow) => {
    setForm({
      id: row.id,
      name: row.name,
      category: row.category,
      imageSrc: row.imageSrc,
      imageAlt: row.imageAlt,
      variantCount: row.variantCount,
      precioBaseCentavos: row.precioBaseCentavos,
      estado: row.estado,
      supplierId: row.supplierId,
    });
    setDrawerOpen(true);
  }, []);

  const saveForm = useCallback(() => {
    if (!form.name.trim() || !form.category.trim()) {
      toast.error("Nombre y categoría son obligatorios");
      return;
    }
    if (form.id) {
      setRows((prev) =>
        prev.map((row) =>
          row.id === form.id
            ? {
                ...row,
                name: form.name.trim(),
                category: form.category.trim(),
                imageSrc: form.imageSrc,
                imageAlt: form.imageAlt,
                variantCount: form.variantCount,
                precioBaseCentavos: form.precioBaseCentavos,
                estado: form.estado,
                supplierId: form.supplierId,
              }
            : row,
        ),
      );
      toast.success("Producto actualizado");
    } else {
      const id = `prod-admin-${Date.now()}`;
      setRows((prev) => [
        {
          id,
          name: form.name.trim(),
          category: form.category.trim(),
          imageSrc: form.imageSrc,
          imageAlt: form.imageAlt || form.name.trim(),
          variantCount: form.variantCount,
          precioBaseCentavos: form.precioBaseCentavos,
          estado: form.estado,
          supplierId: form.supplierId,
        },
        ...prev,
      ]);
      toast.success("Producto creado");
    }
    setDrawerOpen(false);
  }, [form]);

  const columns = useMemo<ColumnDef<AdminProductRow, unknown>[]>(
    () => [
      {
        id: "image",
        accessorKey: "imageSrc",
        enableSorting: false,
        header: "Img",
        meta: { card: "hidden", label: "Imagen" },
        cell: ({ row }) => (
          <Image
            src={row.original.imageSrc}
            alt={row.original.imageAlt}
            width={40}
            height={40}
            className="h-10 w-10 rounded-lg bg-bg object-cover"
          />
        ),
      },
      {
        id: "name",
        accessorKey: "name",
        header: "Nombre",
        meta: { card: "primary", label: "Nombre" },
        cell: ({ row }) => (
          <span className="font-medium">{row.original.name}</span>
        ),
      },
      {
        id: "category",
        accessorKey: "category",
        header: "Categoría",
        meta: { card: "secondary", label: "Categoría" },
        filterFn: arrIncludesSome,
      },
      {
        id: "variantCount",
        accessorKey: "variantCount",
        header: "Variantes",
        meta: { card: "secondary", label: "Variantes" },
        cell: ({ row }) => (
          <span className="tabular-nums">{row.original.variantCount}</span>
        ),
      },
      {
        id: "precioBaseCentavos",
        accessorKey: "precioBaseCentavos",
        header: "Precio base",
        meta: { card: "secondary", label: "Precio base" },
        cell: ({ row }) => (
          <span className="tabular-nums">
            {formatVariantPrice(row.original.precioBaseCentavos, "USD")}
          </span>
        ),
      },
      {
        id: "estado",
        accessorKey: "estado",
        header: "Estado",
        meta: { card: "secondary", label: "Estado" },
        filterFn: arrIncludesSome,
        cell: ({ row }) => <ProductEstadoBadge estado={row.original.estado} />,
      },
      {
        id: "supplierId",
        accessorKey: "supplierId",
        header: "Proveedor",
        meta: { card: "secondary", label: "Proveedor" },
        filterFn: arrIncludesSome,
        cell: ({ row }) =>
          supplierNameById(adminMocks.suppliers, row.original.supplierId),
      },
    ],
    [],
  );

  return (
    <main data-testid="admin-products" className={ADMIN_PAGE_CLASS}>
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight text-text sm:text-3xl">
            Productos
          </h1>
          <p className="text-sm text-muted">
            Catálogo mock — crear y editar en panel lateral.
          </p>
        </div>
        <button type="button" onClick={openCreate} className={ADMIN_CTA_CLASS}>
          Nuevo producto
        </button>
      </header>

      <DataTable
        data={rows}
        columns={columns}
        getRowId={(row) => row.id}
        onRowClick={openEdit}
        facets={[
          {
            columnId: "estado",
            label: "Estado",
            options: ESTADOS.map((e) => ({
              value: e,
              label: productEstadoLabel(e),
            })),
          },
          {
            columnId: "category",
            label: "Categoría",
            options: categories.map((c) => ({ value: c, label: c })),
          },
          {
            columnId: "supplierId",
            label: "Proveedor",
            options: adminMocks.suppliers.map((s) => ({
              value: s.id,
              label: s.name,
            })),
          },
        ]}
        bulkActions={[
          {
            id: "delete",
            label: "Eliminar seleccionados",
            tone: "danger",
            onAction: (ids) => setPendingDeleteIds(ids),
          },
          {
            id: "activate",
            label: "Marcar activo",
            onAction: (ids) => {
              setRows((prev) =>
                prev.map((row) =>
                  ids.includes(row.id) ? { ...row, estado: "activo" } : row,
                ),
              );
              toast.success("Estado actualizado");
            },
          },
        ]}
        empty={{
          title: "Sin productos",
          body: "No hay productos que coincidan con los filtros.",
          ctaLabel: "Nuevo producto",
          onCtaClick: openCreate,
        }}
        globalFilterFn={(row, _id, q) => {
          const needle = q.toLowerCase();
          const p = row.original;
          return (
            p.name.toLowerCase().includes(needle) ||
            p.category.toLowerCase().includes(needle) ||
            productEstadoLabel(p.estado).toLowerCase().includes(needle)
          );
        }}
        testId="admin-products-table"
      />

      <AdminDrawer
        open={drawerOpen}
        title={form.id ? "Editar producto" : "Nuevo producto"}
        onClose={() => setDrawerOpen(false)}
        testId="admin-product-drawer"
        footer={
          <div className="flex flex-wrap justify-end gap-2">
            <button
              type="button"
              onClick={() => setDrawerOpen(false)}
              className={ADMIN_SECONDARY_CTA_CLASS}
            >
              Cancelar
            </button>
            <button type="button" onClick={saveForm} className={ADMIN_CTA_CLASS}>
              Guardar
            </button>
          </div>
        }
      >
        <div className="space-y-4">
          <label className="block space-y-1.5">
            <span className="text-xs font-medium uppercase tracking-wide text-muted">
              Nombre
            </span>
            <input
              className={ADMIN_INPUT_CLASS}
              value={form.name}
              onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
            />
          </label>
          <label className="block space-y-1.5">
            <span className="text-xs font-medium uppercase tracking-wide text-muted">
              Categoría
            </span>
            <input
              className={ADMIN_INPUT_CLASS}
              value={form.category}
              onChange={(e) =>
                setForm((f) => ({ ...f, category: e.target.value }))
              }
            />
          </label>
          <label className="block space-y-1.5">
            <span className="text-xs font-medium uppercase tracking-wide text-muted">
              Estado
            </span>
            <select
              className={ADMIN_INPUT_CLASS}
              value={form.estado}
              onChange={(e) =>
                setForm((f) => ({
                  ...f,
                  estado: e.target.value as AdminProductEstado,
                }))
              }
            >
              {ESTADOS.map((e) => (
                <option key={e} value={e}>
                  {productEstadoLabel(e)}
                </option>
              ))}
            </select>
          </label>
          <label className="block space-y-1.5">
            <span className="text-xs font-medium uppercase tracking-wide text-muted">
              Variantes
            </span>
            <input
              type="number"
              min={1}
              className={ADMIN_INPUT_CLASS}
              value={form.variantCount}
              onChange={(e) =>
                setForm((f) => ({
                  ...f,
                  variantCount: Math.max(1, Number(e.target.value) || 1),
                }))
              }
            />
          </label>
          <label className="block space-y-1.5">
            <span className="text-xs font-medium uppercase tracking-wide text-muted">
              Precio base (centavos USD)
            </span>
            <input
              type="number"
              min={0}
              step={1}
              className={ADMIN_INPUT_CLASS}
              value={form.precioBaseCentavos}
              onChange={(e) =>
                setForm((f) => ({
                  ...f,
                  precioBaseCentavos: Math.max(
                    0,
                    Math.trunc(Number(e.target.value) || 0),
                  ),
                }))
              }
            />
            <span className="text-xs text-muted">
              Display: {formatVariantPrice(form.precioBaseCentavos, "USD")}
            </span>
          </label>
        </div>
      </AdminDrawer>

      <AlertModal
        open={pendingDeleteIds != null}
        title="Eliminar productos"
        description={`Vas a eliminar ${pendingDeleteIds?.length ?? 0} producto(s). Acción mock, se pierde al recargar.`}
        confirmLabel="Eliminar"
        onCancel={() => setPendingDeleteIds(null)}
        onConfirm={() => {
          if (pendingDeleteIds) {
            setRows((prev) =>
              prev.filter((row) => !pendingDeleteIds.includes(row.id)),
            );
            toast.success("Productos eliminados");
          }
          setPendingDeleteIds(null);
        }}
      />
    </main>
  );
}

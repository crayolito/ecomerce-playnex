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

type StubProps = {
  initial: unknown;
  categories: unknown[];
  filters: { q: string; status: string; category: string };
  cloudName: string | null;
};

export function AdminProductsView(_props: StubProps) {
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

  return <main data-testid="admin-products" className={ADMIN_PAGE_CLASS} />;
}

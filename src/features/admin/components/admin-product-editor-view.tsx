"use client";

import type { ComponentProps } from "react";
import { AdminProductEditor } from "./admin-product-drawer";

/**
 * Vista de página completa para `/admin/productos/nuevo` y `/admin/productos/[id]`.
 * Reutiliza el editor del producto en modo página (sin drawer lateral).
 */
export function AdminProductEditorView(props: ComponentProps<typeof AdminProductEditor>) {
  return <AdminProductEditor {...props} mode="page" />;
}

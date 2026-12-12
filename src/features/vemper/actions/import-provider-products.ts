"use server";

import { adminDeps } from "../../admin/data/admin-runtime";
import { importProviderProducts } from "../application/import-provider-products";

/**
 * Import de una selección del catálogo del proveedor (AC-CAT-3/4). El servidor
 * relee el espejo y no confía en títulos ni precios del cliente.
 */
export async function importProviderProductsAction(raw: unknown) {
  return importProviderProducts(adminDeps(), raw);
}

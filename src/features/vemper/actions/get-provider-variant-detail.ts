"use server";

import { adminDeps } from "../../admin/data/admin-runtime";
import { getProviderVariantDetail } from "../application/provider-variant-detail";

/**
 * Lectura on-demand del detalle de un ítem del proveedor (S3): sólo admin,
 * alcance por proveedor + ítem, y pedidos reales acotados con tope.
 */
export async function getProviderVariantDetailAction(raw: unknown) {
  return getProviderVariantDetail(adminDeps(), raw);
}

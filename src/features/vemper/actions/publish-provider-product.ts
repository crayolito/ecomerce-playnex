"use server";

import { adminDeps } from "../../admin/data/admin-runtime";
import {
  markProviderProductReviewed,
  publishProviderProduct,
} from "../application/admin-provider-products";

/** Publicar un producto importado: explícito, sólo con validación vigente `valid`. */
export async function publishProviderProductAction(raw: unknown) {
  return publishProviderProduct(adminDeps(), raw);
}

/** Limpiar la marca "nuevo" sin publicar. */
export async function markProviderProductReviewedAction(raw: unknown) {
  return markProviderProductReviewed(adminDeps(), raw);
}

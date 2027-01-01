import { z } from "zod";
import { BusinessError } from "../../../lib/errors/problem";
import { VALIDATION_FAILED, VARIANT_NOT_FOUND } from "../../../lib/errors/codes";
import { runAdminRead, type ActionResult, type AdminDeps } from "../../admin/data";
import {
  loadProviderVariantDetail,
  PROVIDER_VARIANT_ORDER_LIMIT,
  type ProviderVariantDetail,
} from "../data/provider-variant-detail";

/**
 * S3 — detalle de un ítem del catálogo del proveedor y sus pedidos vinculados.
 * La autorización admin vive en `runAdminRead`; el ítem se busca siempre
 * acotado al `provider` recibido (IDOR/BOLA: un ítem ajeno ⇒ VARIANT_NOT_FOUND).
 */

const providerId = z.string().regex(/^[a-z][a-z0-9_]{1,31}$/, "proveedor inválido");

export const providerVariantDetailSchema = z.strictObject({
  provider: providerId,
  providerVariantId: z.string().uuid(),
});

export async function getProviderVariantDetail(
  deps: AdminDeps,
  raw: unknown,
): Promise<ActionResult<ProviderVariantDetail>> {
  return runAdminRead(deps, "providers.variant.detail", async (db) => {
    const parsed = providerVariantDetailSchema.safeParse(raw);
    if (!parsed.success) throw new BusinessError(VALIDATION_FAILED);
    const detail = await loadProviderVariantDetail(
      db,
      parsed.data.provider,
      parsed.data.providerVariantId,
      PROVIDER_VARIANT_ORDER_LIMIT,
    );
    if (!detail) throw new BusinessError(VARIANT_NOT_FOUND);
    return detail;
  });
}

import { z } from "zod";
import { BusinessError } from "../../../lib/errors/problem";
import { PRODUCT_NOT_FOUND, PROVIDER_PRODUCT_INVALID } from "../../../lib/errors/codes";
import { runAdminMutation, type ActionResult, type AdminDeps } from "../../admin/data";
import type { MutationOutcome } from "../../admin/data/admin-mutation";

/**
 * Publicar y "revisado" del producto importado (AC-CAT-4, AC-VAL-3).
 *
 * Publicar es explícito y separado del import: activa el producto **sólo** si
 * todas sus variantes de proveedor siguen `valid`, activas y presentes en el
 * espejo. La disponibilidad final la decide igual `v_variant_availability`.
 */

const providerId = z.string().regex(/^[a-z][a-z0-9_]{1,31}$/, "proveedor inválido");

export const providerProductSchema = z.strictObject({
  provider: providerId,
  productId: z.string().uuid(),
});

export type ProviderProductActionResult = {
  productId: string;
  status: "active" | "hidden";
  isNew: boolean;
};

type ProductMirrorState = {
  status: string;
  is_new: boolean;
  invalid_variants: string;
  total_linked: string;
};

async function loadProductMirrorState(
  client: { query: (sql: string, params?: unknown[]) => Promise<{ rows: ProductMirrorState[] }> },
  provider: string,
  productId: string,
): Promise<ProductMirrorState | null> {
  const result = await client.query(
    `SELECT p.status, p.is_new,
            (SELECT count(*) FROM product_variants v
              JOIN provider_variants pv ON pv.id = v.provider_variant_id
             WHERE v.product_id = p.id AND v.deleted_at IS NULL
               AND pv.provider = $1
               AND (pv.validation_status <> 'valid' OR NOT pv.is_active OR pv.missing_since IS NOT NULL)
            ) AS invalid_variants,
            (SELECT count(*) FROM product_variants v
              JOIN provider_variants pv ON pv.id = v.provider_variant_id
             WHERE v.product_id = p.id AND v.deleted_at IS NULL AND pv.provider = $1
            ) AS total_linked
       FROM products p
      WHERE p.id = $2 AND p.deleted_at IS NULL`,
    [provider, productId],
  );
  return result.rows[0] ?? null;
}

export async function publishProviderProduct(
  deps: AdminDeps,
  raw: unknown,
): Promise<ActionResult<ProviderProductActionResult>> {
  return runAdminMutation(deps, raw, {
    action: "provider.product.publish",
    entityType: "product",
    invalidate: "price",
    schema: providerProductSchema,
    mutate: async (client, input): Promise<MutationOutcome<ProviderProductActionResult>> => {
      const state = await loadProductMirrorState(client, input.provider, input.productId);
      if (!state || Number(state.total_linked) === 0) throw new BusinessError(PRODUCT_NOT_FOUND);
      if (Number(state.invalid_variants) > 0) {
        // Fail-closed: un ítem inválido no se publica y el motivo es visible (AC-VAL-3).
        throw new BusinessError(PROVIDER_PRODUCT_INVALID);
      }
      await client.query(`UPDATE products SET status = 'active', updated_at = now() WHERE id = $1`, [
        input.productId,
      ]);
      return {
        entityId: input.productId,
        before: { status: state.status, isNew: state.is_new },
        after: { status: "active", isNew: state.is_new },
        data: { productId: input.productId, status: "active", isNew: state.is_new },
      };
    },
  });
}

/** "Revisado": limpia la marca de nuevo; nunca toca el estado de publicación. */
export async function markProviderProductReviewed(
  deps: AdminDeps,
  raw: unknown,
): Promise<ActionResult<ProviderProductActionResult>> {
  return runAdminMutation(deps, raw, {
    action: "provider.product.reviewed",
    entityType: "product",
    invalidate: null,
    schema: providerProductSchema,
    mutate: async (client, input): Promise<MutationOutcome<ProviderProductActionResult>> => {
      const state = await loadProductMirrorState(client, input.provider, input.productId);
      if (!state || Number(state.total_linked) === 0) throw new BusinessError(PRODUCT_NOT_FOUND);
      await client.query(`UPDATE products SET is_new = false, updated_at = now() WHERE id = $1`, [
        input.productId,
      ]);
      return {
        entityId: input.productId,
        before: { status: state.status, isNew: state.is_new },
        after: { status: state.status, isNew: false },
        data: {
          productId: input.productId,
          status: state.status === "active" ? "active" : "hidden",
          isNew: false,
        },
      };
    },
  });
}

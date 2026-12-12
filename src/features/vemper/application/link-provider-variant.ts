import { z } from "zod";
import { BusinessError } from "../../../lib/errors/problem";
import { VARIANT_NOT_FOUND, VARIANT_POLICY_VIOLATION } from "../../../lib/errors/codes";
import {
  runAdminMutation,
  type ActionResult,
  type AdminDeps,
} from "../../admin/data";
import type { MutationOutcome } from "../../admin/data/admin-mutation";
import {
  findProductVariantLinkSnapshot,
  findProviderVariantForLink,
  linkProductVariant,
  unlinkProductVariant,
} from "../data/provider-link";

/**
 * Proveedores cuyo alta de plan no pide campos al comprador: `POST /lines` de
 * ZonaMovie sólo necesita `plan_id` (username/bouquets los genera el proveedor),
 * así que el mapeo variante ↔ plan es `product_variants ↔ provider_variants`.
 *
 * Vemper queda FUERA: sus recargas piden un dato por producto (NV-4 sin
 * verificar), y vincular sin ese mapeo produciría órdenes sin datos.
 *
 * Vive en datos/config y no en el dominio (design §6.3), porque la lista es
 * operativa. Si el dev quiere administrarla desde la DB, eso es una migración
 * (`provider_accounts.input_schema`), reservada a otra sesión: hoy no existe esa
 * columna y la spec E-2 la asume.
 */
export const NO_INPUT_LINK_PROVIDERS = ["zonamovie"] as const;

export function supportsNoInputLinking(provider: string): boolean {
  return (NO_INPUT_LINK_PROVIDERS as readonly string[]).includes(provider);
}

const marginPct = z.number().min(0).max(1000);

/** Allowlist estricta (§6.1): lo que no está acá se rechaza, montos incluidos. */
export const linkProviderVariantSchema = z.strictObject({
  productVariantId: z.string().uuid(),
  /** `null` = baja del vínculo. */
  providerVariantId: z.string().uuid().nullable(),
  fulfillmentType: z.enum(["provider_code", "provider_topup"]).optional(),
  isEnabled: z.boolean().optional(),
  margins: z
    .strictObject({
      clientBob: marginPct.optional(),
      clientUsd: marginPct.optional(),
      resellerBob: marginPct.optional(),
      resellerUsd: marginPct.optional(),
    })
    .optional(),
});

export type LinkProviderVariantResult = {
  productVariantId: string;
  providerVariantId: string | null;
  fulfillmentType: string;
  isEnabled: boolean;
};

/**
 * Alta/edición/baja del vínculo variante ↔ plan (E-2, design §6.2).
 *
 * `runAdminMutation` aporta authz (admin), rate limit, allowlist estricta, TX
 * única y el audit `variant.provider_link` con before/after sin secretos.
 * Rechazos de política —`own_stock`/`manual_chat`, campos en `input_schema` que
 * el proveedor no puede satisfacer, o un proveedor sin linking habilitado—
 * cortan ANTES de escribir.
 */
export async function linkProviderVariant(
  deps: AdminDeps,
  raw: unknown,
): Promise<ActionResult<LinkProviderVariantResult>> {
  return runAdminMutation<typeof linkProviderVariantSchema, LinkProviderVariantResult>(deps, raw, {
    action: "variant.provider_link",
    entityType: "variant",
    invalidate: "price",
    schema: linkProviderVariantSchema,
    mutate: async (client, input): Promise<MutationOutcome<LinkProviderVariantResult>> => {
      const before = await findProductVariantLinkSnapshot(client, input.productVariantId);
      if (!before) throw new BusinessError(VARIANT_NOT_FOUND);

      if (input.providerVariantId === null) {
        await unlinkProductVariant(client, input.productVariantId);
        return {
          entityId: input.productVariantId,
          before,
          after: {
            fulfillmentType: "manual_chat",
            providerVariantId: null,
            priceMode: "fixed",
          },
          data: {
            productVariantId: input.productVariantId,
            providerVariantId: null,
            fulfillmentType: "manual_chat",
            isEnabled: false,
          },
        };
      }

      if (input.fulfillmentType === undefined) {
        throw new BusinessError(VARIANT_POLICY_VIOLATION, "fulfillmentType es obligatorio para vincular");
      }

      const mirror = await findProviderVariantForLink(client, input.providerVariantId);
      if (!mirror) throw new BusinessError(VARIANT_NOT_FOUND);
      if (!supportsNoInputLinking(mirror.provider)) {
        throw new BusinessError(
          VARIANT_POLICY_VIOLATION,
          "El proveedor exige datos por producto: el linking todavía no está habilitado",
        );
      }
      if (!mirror.isActive || mirror.missingSince !== null) {
        throw new BusinessError(VARIANT_POLICY_VIOLATION, "El plan no está activo en el espejo");
      }

      await linkProductVariant(client, {
        productVariantId: input.productVariantId,
        providerVariantId: input.providerVariantId,
        fulfillmentType: input.fulfillmentType,
        // El costo se copia del espejo: el cliente nunca envía montos.
        cost: mirror.cost,
        isEnabled: input.isEnabled ?? false,
        margins: {
          clientBob: input.margins?.clientBob ?? null,
          clientUsd: input.margins?.clientUsd ?? null,
          resellerBob: input.margins?.resellerBob ?? null,
          resellerUsd: input.margins?.resellerUsd ?? null,
        },
      });

      return {
        entityId: input.productVariantId,
        before,
        after: {
          fulfillmentType: input.fulfillmentType,
          providerVariantId: input.providerVariantId,
          provider: mirror.provider,
          externalPriceId: mirror.externalPriceId,
          costAmount: mirror.cost,
          isEnabled: input.isEnabled ?? false,
        },
        data: {
          productVariantId: input.productVariantId,
          providerVariantId: input.providerVariantId,
          fulfillmentType: input.fulfillmentType,
          isEnabled: input.isEnabled ?? false,
        },
      };
    },
  });
}

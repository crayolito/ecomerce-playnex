import { isInternalPoolProductType } from "../../../lib/catalog/buyer-variant";
import { STOCK_IMPORT_INVALID, VALIDATION_FAILED } from "../../../lib/errors/codes";
import {
  AdminValidationError,
  runAdminMutation,
  type ActionResult,
  type AdminDeps,
} from "../data/admin-mutation";
import * as ops from "../data/catalog-admin-ops";
import { assertVariantPolicy, variantCreateSchema } from "../data/catalog-schemas";
import { loadStockUnits, type ImportResultDTO } from "./import-stock";

const MAX_REPORTED_ROWS = 50;

/** Immediate unit variants store exactly one credential; rejection never echoes its content. */
function assertSingleUnitStored(result: ImportResultDTO): void {
  if (result.valid === 1 && result.rejected === 0) return;
  const errors = result.errors
    .slice(0, MAX_REPORTED_ROWS)
    .map((error) => `${error.row}:${error.reason}`);
  throw new AdminValidationError(
    { stockText: errors.length > 0 ? errors : ["expected exactly one credential"] },
    STOCK_IMPORT_INVALID,
  );
}

/**
 * Creates a variant and, for `own_stock` Accounts/Codes, its single credential in the same
 * transaction: a unit variant never exists without exactly one stock unit.
 */
export function createVariant(
  deps: AdminDeps,
  raw: unknown,
): Promise<ActionResult<Record<string, unknown>>> {
  return runAdminMutation(deps, raw, {
    action: "catalog.variant.create",
    entityType: "variant",
    invalidate: "price",
    precheck: assertVariantPolicy,
    schema: variantCreateSchema,
    mutate: async (client, input, actor) => {
      const outcome = await ops.createVariant(client, input);
      const manualType = await ops.productManualFulfillmentType(client, input.productId);
      const hiddenUnit =
        isInternalPoolProductType(manualType) && outcome.data.fulfillment_type === "own_stock";
      if (!hiddenUnit) {
        if (input.stockText !== undefined) {
          throw new AdminValidationError({ stockText: ["unexpected"] }, VALIDATION_FAILED);
        }
        return outcome;
      }
      if (input.stockText === undefined) {
        throw new AdminValidationError({ stockText: ["required"] }, STOCK_IMPORT_INVALID);
      }

      const stock = await loadStockUnits(deps, client, {
        variantId: String(outcome.data.id),
        text: input.stockText,
        filename: null,
        actorUserId: actor.userId,
      });
      assertSingleUnitStored(stock);
      const duplicate = await client.query<{ duplicate: boolean }>(
        `SELECT EXISTS (
           SELECT 1
             FROM stock_units su
             JOIN product_variants v ON v.id = su.variant_id
            WHERE v.product_id = $1
              AND v.deleted_at IS NULL
              AND v.id <> $2
              AND su.content_hash IN (SELECT content_hash FROM stock_units WHERE variant_id = $2)
         ) AS duplicate`,
        [input.productId, String(outcome.data.id)],
      );
      if (duplicate.rows[0]?.duplicate) {
        throw new AdminValidationError({ stockText: ["1:DUPLICATE"] }, STOCK_IMPORT_INVALID);
      }
      const after =
        typeof outcome.after === "object" && outcome.after !== null ? outcome.after : {};
      return {
        ...outcome,
        after: { ...after, stockUnits: stock.valid },
      };
    },
  });
}

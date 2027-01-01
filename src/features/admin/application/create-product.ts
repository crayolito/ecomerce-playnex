import { STOCK_IMPORT_INVALID } from "../../../lib/errors/codes";
import { PRODUCT_DESCRIPTION_HTML_MAX_BYTES } from "../../../lib/html/constants";
import {
  AdminValidationError,
  runAdminMutation,
  type ActionResult,
  type AdminDeps,
} from "../data/admin-mutation";
import * as ops from "../data/catalog-admin-ops";
import { productCreateSchema } from "../data/catalog-schemas";
import { assertHtmlBytesWithinLimit } from "../data/content-pages-schemas";
import { loadStockUnits, type ImportResultDTO } from "./import-stock";

/** Enough to fix a pasted batch without returning thousands of rows. */
const MAX_REPORTED_ROWS = 50;

/** Creation is all or nothing and an immediate variant is one unit: exactly one credential. */
function assertEveryUnitStored(result: ImportResultDTO): void {
  if (result.rejected > 0) {
    throw new AdminValidationError(
      {
        "initialVariant.stockText": result.errors
          .slice(0, MAX_REPORTED_ROWS)
          .map((error) => `${error.row}:${error.reason}`),
      },
      STOCK_IMPORT_INVALID,
    );
  }
  if (result.valid !== 1) {
    throw new AdminValidationError(
      { "initialVariant.stockText": ["expected exactly one credential"] },
      STOCK_IMPORT_INVALID,
    );
  }
}

/**
 * Creates the product and, for immediate delivery, its credentials in the same transaction:
 * an instant product never exists without stock.
 */
export function createProduct(
  deps: AdminDeps,
  raw: unknown,
): Promise<ActionResult<Record<string, unknown>>> {
  return runAdminMutation(deps, raw, {
    action: "catalog.product.create",
    entityType: "product",
    invalidate: null,
    precheck: (input) => {
      for (const field of ["descriptionHtml", "requirementsHtml", "instructionsHtml"]) {
        assertHtmlBytesWithinLimit(input, field, PRODUCT_DESCRIPTION_HTML_MAX_BYTES);
      }
    },
    schema: productCreateSchema,
    mutate: async (client, input, actor) => {
      const { initialVariantId, ...outcome } = await ops.createProduct(client, input);
      const stockText = input.initialVariant?.stockText;
      if (stockText === undefined || initialVariantId === null) return outcome;

      const stock = await loadStockUnits(deps, client, {
        variantId: initialVariantId,
        text: stockText,
        filename: null,
        actorUserId: actor.userId,
      });
      assertEveryUnitStored(stock);
      return {
        ...outcome,
        after: { ...outcome.after, stockUnits: stock.valid },
        data: { ...outcome.data, initial_stock_units: stock.valid },
      };
    },
  });
}

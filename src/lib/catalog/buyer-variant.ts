/** Present only when the buyer must not see the variant; `variantName` itself stays intact. */
type BuyerVariantVisibility = { hideVariant?: boolean };

/** Admin Accounts and Codes (`account_pool`/`code_pool`): the buyer never chooses a variant. */
export function isInternalPoolProductType(value: string | null | undefined): boolean {
  return value === "account_pool" || value === "code_pool";
}

/**
 * Each `own_stock` variant of Internal Accounts and Codes is one stock unit with one credential.
 * Legacy variants that still hold multiple units keep working until sold.
 */
export function isUnitStockVariantProduct(
  productType: string | null | undefined,
  fulfillmentType: string | null | undefined,
): boolean {
  return isInternalPoolProductType(productType) && fulfillmentType === "own_stock";
}

/**
 * Admin Accounts and Codes have one internal variant the buyer never chooses.
 * Decided by `products.manual_fulfillment_type`; anything a provider delivers keeps its variant.
 */
export function buyerVariantVisibility(
  productType: string | null | undefined,
  fulfillmentType: string | null | undefined,
): BuyerVariantVisibility {
  const own = fulfillmentType === "manual_chat" || fulfillmentType === "own_stock";
  return isInternalPoolProductType(productType) && own ? { hideVariant: true } : {};
}

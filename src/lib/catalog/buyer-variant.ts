/** Present only when the buyer must not see the variant; `variantName` itself stays intact. */
type BuyerVariantVisibility = { hideVariant?: boolean };

/**
 * Admin Accounts and Codes have one internal variant the buyer never chooses.
 * Decided by `products.manual_fulfillment_type`; anything a provider delivers keeps its variant.
 */
export function buyerVariantVisibility(
  productType: string | null | undefined,
  fulfillmentType: string | null | undefined,
): BuyerVariantVisibility {
  const internal = productType === "account_pool" || productType === "code_pool";
  const own = fulfillmentType === "manual_chat" || fulfillmentType === "own_stock";
  return internal && own ? { hideVariant: true } : {};
}

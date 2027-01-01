import "server-only";
import { CONFIG_MISSING } from "../../../lib/errors/codes";
import { BusinessError } from "../../../lib/errors/problem";
import { queryPublishedLegalLinks } from "../../content-pages/data/legal-links";
import type { Queryable } from "../../product-detail/lib/price-fx";

/**
 * Server-side legal contract gate: order creation requires both Terms and
 * Privacy published and usable. Missing contract rejects before touching
 * orders/payments (same error code as other incomplete checkout configuration).
 */
export async function assertPublishedLegalContract(
  db: Pick<Queryable, "query">,
): Promise<void> {
  const links = await queryPublishedLegalLinks(db);
  const hasTerms = links.some((link) => link.slug === "terminos");
  const hasPrivacy = links.some((link) => link.slug === "privacidad");
  if (!hasTerms || !hasPrivacy) throw new BusinessError(CONFIG_MISSING);
}

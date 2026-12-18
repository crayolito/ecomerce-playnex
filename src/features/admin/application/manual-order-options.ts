import { z } from "zod";
import {
  AdminValidationError,
  runAdminLimitedRead,
  type ActionResult,
  type AdminDeps,
} from "../data/admin-mutation";
import {
  findManualOrderBuyers,
  searchManualOrderVariants,
  type ManualOrderBuyerOption,
  type ManualOrderVariantOption,
} from "../data/manual-order-options";

export type { ManualOrderBuyerOption, ManualOrderVariantOption };

const SEARCH_VARIANT_LIMIT = 25;
const SPEC_SEARCH_WINDOW_MS = 60_000;
const SPEC_SEARCH_LIMIT = 60;

const variantSearchSchema = z.strictObject({
  q: z.string().trim().min(1).max(120),
});

const buyerSearchSchema = z.strictObject({
  email: z.email().max(254),
});

/** Búsqueda de variantes para el alta manual (admin-only, búsqueda acotada). */
export async function searchManualOrderVariantsAction(
  deps: AdminDeps,
  raw: unknown,
): Promise<ActionResult<ManualOrderVariantOption[]>> {
  return runAdminLimitedRead(
    deps,
    "orders.manual_create.search_variants",
    { key: (session) => `admin:manual-order-search:${session.userId}`, limit: SPEC_SEARCH_LIMIT, windowMs: SPEC_SEARCH_WINDOW_MS },
    async (db) => {
      const parsed = variantSearchSchema.safeParse(raw);
      if (!parsed.success) throw new AdminValidationError({ q: ["invalid"] });
      return searchManualOrderVariants(db, { q: parsed.data.q, limit: SEARCH_VARIANT_LIMIT });
    },
  );
}

/** Resuelve usuario registrado por email (para pedidos de customer/reseller). */
export async function findManualOrderBuyersAction(
  deps: AdminDeps,
  raw: unknown,
): Promise<ActionResult<ManualOrderBuyerOption[]>> {
  return runAdminLimitedRead(
    deps,
    "orders.manual_create.search_buyers",
    { key: (session) => `admin:manual-order-search:${session.userId}`, limit: SPEC_SEARCH_LIMIT, windowMs: SPEC_SEARCH_WINDOW_MS },
    async (db) => {
      const parsed = buyerSearchSchema.safeParse(raw);
      if (!parsed.success) throw new AdminValidationError({ email: ["invalid"] });
      return findManualOrderBuyers(db, { email: parsed.data.email });
    },
  );
}

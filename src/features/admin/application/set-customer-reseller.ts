import { z } from "zod";
import {
  runAdminMutation,
  type ActionResult,
  type AdminDeps,
} from "../data/admin-mutation";
import { setCustomerReseller as applyReseller, type CustomerModerationDTO } from "../data/customers";

export type { CustomerModerationDTO };

const inputSchema = z.strictObject({
  userId: z.uuid(),
  reseller: z.boolean(),
});

/**
 * AC-CLI-5/6 (spec §7.2): autorizar/revocar revendedor. El rol habilita los precios
 * `markup_*_reseller_pct`, por eso el cambio invalida `catalog:price` tras el COMMIT.
 */
export async function setCustomerReseller(
  deps: AdminDeps,
  raw: unknown,
): Promise<ActionResult<CustomerModerationDTO>> {
  const parsed = inputSchema.safeParse(raw);
  const action =
    parsed.success && parsed.data.reseller ? "admin.user.reseller_authorize" : "admin.user.reseller_revoke";
  return runAdminMutation(deps, raw, {
    action,
    entityType: "user",
    invalidate: "price",
    schema: inputSchema,
    mutate: (client, input, actor) => applyReseller(client, input, actor),
  });
}

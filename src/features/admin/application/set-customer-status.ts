import { z } from "zod";
import {
  runAdminMutation,
  type ActionResult,
  type AdminDeps,
} from "../data/admin-mutation";
import { setCustomerStatus as applyStatus, type CustomerModerationDTO } from "../data/customers";

export type { CustomerModerationDTO };

const inputSchema = z.strictObject({
  userId: z.uuid(),
  status: z.enum(["active", "suspended"]),
});

/**
 * AC-CLI-3/4 (spec §7.2): suspender/reactivar. La acción auditada distingue el verbo;
 * las guardas, la revocación de sesiones y el `FOR UPDATE` viven en el comando.
 */
export async function setCustomerStatus(
  deps: AdminDeps,
  raw: unknown,
): Promise<ActionResult<CustomerModerationDTO>> {
  const parsed = inputSchema.safeParse(raw);
  const action =
    parsed.success && parsed.data.status === "suspended" ? "admin.user.suspend" : "admin.user.reactivate";
  return runAdminMutation(deps, raw, {
    action,
    entityType: "user",
    invalidate: null,
    schema: inputSchema,
    mutate: (client, input, actor) => applyStatus(client, input, actor),
  });
}

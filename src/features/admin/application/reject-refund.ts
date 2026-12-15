import type { PoolClient } from "pg";
import { z } from "zod";
import {
  runAdminMutation,
  sanitizeIp,
  type ActionResult,
  type AdminDeps,
} from "../data/admin-mutation";
import { enforceActionRateLimit } from "../lib/action-rate-limit";
import {
  REFUND_DECISION_LIMIT,
  REFUND_DECISION_WINDOW_MS,
} from "./approve-refund";
import type { RefundDecisionPort } from "../ports/refund-decision-port";

/**
 * El motivo se valida en Pagos (`planReject`): vacío o > 300 ⇒
 * `REFUND_REJECT_REASON_REQUIRED` (422). Acá solo se acota el tamaño del wire y
 * el motivo **no** se devuelve en el DTO ni se escribe fuera de `audit_log`.
 */
const rejectSchema = z.strictObject({
  refundId: z.uuid(),
  reason: z.string().max(300),
});

export type RejectRefundDTO = {
  id: string;
  status: "rejected";
};

/** AC-ORD-10: rechazar desde `requested` o `approved`, sin tocar dinero. */
export function rejectRefund(
  deps: AdminDeps,
  port: RefundDecisionPort<PoolClient>,
  raw: unknown,
): Promise<ActionResult<RejectRefundDTO>> {
  return runAdminMutation(deps, raw, {
    action: "admin.refund.reject",
    entityType: "refund",
    invalidate: null,
    schema: rejectSchema,
    mutate: async (client, input, actor) => {
      enforceActionRateLimit(deps, {
        key: `admin:refund-reject:${actor.userId}`,
        limit: REFUND_DECISION_LIMIT,
        windowMs: REFUND_DECISION_WINDOW_MS,
      });
      const ip = sanitizeIp(await deps.getIp());
      const result = await port.reject(client, {
        refundId: input.refundId,
        actorUserId: actor.userId,
        reason: input.reason,
        ip,
        correlationId: actor.correlationId ?? null,
      });
      return {
        entityId: result.refundId,
        // El motivo solo vive en el audit de Pagos (`refund.reject`).
        before: null,
        after: { status: result.status },
        data: { id: result.refundId, status: result.status },
      };
    },
  });
}

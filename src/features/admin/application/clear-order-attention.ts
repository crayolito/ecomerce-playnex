import { z } from "zod";
import { ORDER_NOT_FOUND } from "../../../lib/errors/codes";
import { BusinessError } from "../../../lib/errors/problem";
import { checkRateLimit } from "../../../lib/rate-limit/memory-rate-limit";
import {
  RateLimitedError,
  runAdminMutation,
  type ActionResult,
  type AdminDeps,
} from "../data/admin-mutation";

/** 120/h por actor, además del techo global del orquestador. */
export const ORDER_ATTENTION_LIMIT = 120;
export const ORDER_ATTENTION_WINDOW_MS = 60 * 60 * 1000;

export type ClearOrderAttentionDTO = { id: string; cleared: boolean };

/**
 * AC-ORD-3: el admin solo baja `needs_attention` (no cambia estado: AC-ORD-4).
 * `cleared:false` cuando ya estaba en `false` — idempotente, no error.
 */
const inputSchema = z.strictObject({
  orderId: z.uuid(),
  reason: z.string().trim().min(1).max(300),
});

export function clearOrderAttention(
  deps: AdminDeps,
  raw: unknown,
): Promise<ActionResult<ClearOrderAttentionDTO>> {
  return runAdminMutation(deps, raw, {
    action: "order.attention.clear",
    entityType: "order",
    invalidate: null,
    schema: inputSchema,
    mutate: async (client, input, actor) => {
      const limit = checkRateLimit({
        key: `admin:order-attention:${actor.userId}`,
        limit: ORDER_ATTENTION_LIMIT,
        windowMs: ORDER_ATTENTION_WINDOW_MS,
        clock: deps.clock,
      });
      if (!limit.allowed) throw new RateLimitedError(limit.retryAfterSec);

      const updated = await client.query<{ id: string }>(
        `UPDATE orders
            SET needs_attention = false, updated_at = now()
          WHERE id = $1::uuid AND needs_attention = true
          RETURNING id::text AS id`,
        [input.orderId],
      );
      if (!updated.rows[0]) {
        const exists = await client.query(`SELECT 1 FROM orders WHERE id = $1::uuid`, [input.orderId]);
        if (!exists.rows[0]) throw new BusinessError(ORDER_NOT_FOUND);
        // Ya estaba despejado: no-op idempotente, sin segundo audit de cambio.
        const data: ClearOrderAttentionDTO = { id: input.orderId, cleared: false };
        return { entityId: input.orderId, before: null, after: null, data };
      }
      const data: ClearOrderAttentionDTO = { id: updated.rows[0].id, cleared: true };
      return {
        entityId: updated.rows[0].id,
        before: { needs_attention: true },
        // El motivo vive en el audit (no hay columna); nunca lleva email del cliente.
        after: { needs_attention: false, reason: input.reason },
        data,
      };
    },
  });
}

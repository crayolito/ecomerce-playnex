import { z } from "zod";
import { BusinessError } from "../../../lib/errors/problem";
import { PROVIDER_ACCOUNT_NOT_FOUND } from "../../../lib/errors/codes";
import { runAdminMutation, runAdminRead, type ActionResult, type AdminDeps } from "../../admin/data";
import { getProviderFailure, listProviderFailures, type AdminProviderFailure } from "../data/admin-failures";
import { createAdminChatRequest, type AdminChatRequestDTO } from "./admin-chat-request";

/**
 * Cola admin de fallos (U7.3): lectura y resolución de encargos
 * `failed` / `requires_action`. Sin botón de reintento manual (AC-V27): la
 * única salida es "resolver por chat", que abre la conversación con soporte.
 */
export type AdminFailuresView = {
  failures: AdminProviderFailure[];
  asOf: string;
};

export async function getAdminFailures(deps: AdminDeps): Promise<ActionResult<AdminFailuresView>> {
  return runAdminRead(deps, "providers.read", async (db) => ({
    failures: await listProviderFailures(db),
    asOf: new Date().toISOString(),
  }));
}

const resolveSchema = z.strictObject({
  providerOrderId: z.string().uuid(),
  note: z.string().trim().min(3).max(300),
});

export type ResolveFailureDTO = AdminChatRequestDTO & { providerOrderId: string; resolved: boolean };

/**
 * "Resolver por chat": abre (o reutiliza) la conversación de la orden y marca
 * el encargo como resuelto manualmente (`requires_action` es terminal salvo
 * esta salida humana). Todo en la MISMA TX: sin conversación no hay marca.
 */
export async function resolveProviderFailureByChat(
  deps: AdminDeps,
  raw: unknown,
): Promise<ActionResult<ResolveFailureDTO>> {
  return runAdminMutation(deps, raw, {
    action: "provider.failure.resolve",
    entityType: "provider_order",
    invalidate: null,
    schema: resolveSchema,
    mutate: async (client, input, actor) => {
      const failure = await getProviderFailure(client, input.providerOrderId);
      if (!failure || failure.orderPublicCode === null) {
        throw new BusinessError(PROVIDER_ACCOUNT_NOT_FOUND);
      }

      const chat = await createAdminChatRequest(client, {
        orderId: failure.orderPublicCode,
        topic: "order_issue",
        note: input.note,
        actorUserId: actor.userId,
      });
      if (!chat.ok) {
        // Sin conversación no se marca nada: el fallo sigue visible en la cola.
        throw new BusinessError(chat.error);
      }

      const updated = await client.query<{ id: string }>(
        `UPDATE provider_orders
            SET status = 'requires_action',
                last_error = COALESCE(last_error, '') || ' | resuelto por admin via chat',
                updated_at = now()
          WHERE id = $1::uuid AND status IN ('failed', 'requires_action')
          RETURNING id::text AS id`,
        [input.providerOrderId],
      );
      if (!updated.rows[0]) throw new BusinessError(PROVIDER_ACCOUNT_NOT_FOUND);

      return {
        entityId: input.providerOrderId,
        before: { status: failure.status },
        after: { status: "requires_action", chatConversationId: chat.data.conversationId },
        data: {
          providerOrderId: input.providerOrderId,
          resolved: true,
          conversationId: chat.data.conversationId,
          reused: chat.data.reused,
        },
      };
    },
  });
}

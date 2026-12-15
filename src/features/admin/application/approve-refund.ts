import type { PoolClient } from "pg";
import { z } from "zod";
import {
  runAdminMutation,
  sanitizeIp,
  type ActionResult,
  type AdminDeps,
} from "../data/admin-mutation";
import { enforceActionRateLimit } from "../lib/action-rate-limit";
import type { RefundDecisionPort } from "../ports/refund-decision-port";

/** `admin:refund-approve:*` 60/h por actor (design §8), además del techo global. */
export const REFUND_DECISION_LIMIT = 60;
export const REFUND_DECISION_WINDOW_MS = 60 * 60 * 1000;

/** Respuesta mínima (design §8): id + estado. Montos y contacto nunca vuelven al cliente. */
export type RefundDecisionDTO = {
  id: string;
  status: "approved" | "done";
};

const walletSchema = z.strictObject({ refundId: z.uuid() });
const originalMethodSchema = z.strictObject({
  refundId: z.uuid(),
  /** Referencia de la devolución manual; opcional al coordinar (≤ 120). */
  externalRef: z.string().trim().min(1).max(120).optional(),
});
const markDoneSchema = z.strictObject({
  refundId: z.uuid(),
  /** Obligatorio: firma existente de Pagos (`adminMarkRefundDone`). */
  externalRef: z.string().trim().min(1).max(120),
});

/** AC-ORD-8: "Acreditar a saldo" — solo pedido con usuario; Pagos acredita el ledger. */
export function approveRefundToWallet(
  deps: AdminDeps,
  port: RefundDecisionPort<PoolClient>,
  raw: unknown,
): Promise<ActionResult<RefundDecisionDTO>> {
  return runAdminMutation(deps, raw, {
    action: "admin.refund.approve",
    entityType: "refund",
    invalidate: null,
    schema: walletSchema,
    mutate: async (client, input, actor) => {
      enforceActionRateLimit(deps, {
        key: `admin:refund-approve:${actor.userId}`,
        limit: REFUND_DECISION_LIMIT,
        windowMs: REFUND_DECISION_WINDOW_MS,
      });
      const ip = sanitizeIp(await deps.getIp());
      const result = await port.approve(client, {
        refundId: input.refundId,
        actorUserId: actor.userId,
        destination: "wallet",
        ip,
        correlationId: actor.correlationId ?? null,
      });
      return {
        entityId: result.refundId,
        before: { status: "requested" },
        // Sin email, montos ni contenido: solo la transición y el destino elegido.
        after: { status: result.status, destination: result.destination },
        data: { id: result.refundId, status: result.status },
      };
    },
  });
}

/** AC-ORD-9: "Coordinar devolución" — registrado o invitado; sin ledger. */
export function approveRefundToOriginalMethod(
  deps: AdminDeps,
  port: RefundDecisionPort<PoolClient>,
  raw: unknown,
): Promise<ActionResult<RefundDecisionDTO>> {
  return runAdminMutation(deps, raw, {
    action: "admin.refund.approve",
    entityType: "refund",
    invalidate: null,
    schema: originalMethodSchema,
    mutate: async (client, input, actor) => {
      enforceActionRateLimit(deps, {
        key: `admin:refund-approve:${actor.userId}`,
        limit: REFUND_DECISION_LIMIT,
        windowMs: REFUND_DECISION_WINDOW_MS,
      });
      const ip = sanitizeIp(await deps.getIp());
      const result = await port.approve(client, {
        refundId: input.refundId,
        actorUserId: actor.userId,
        destination: "original_method",
        externalRef: input.externalRef ?? null,
        ip,
        correlationId: actor.correlationId ?? null,
      });
      return {
        entityId: result.refundId,
        before: { status: "requested" },
        after: { status: result.status, destination: result.destination },
        data: { id: result.refundId, status: result.status },
      };
    },
  });
}

/** AC-ORD-9b: "Marcar devuelto" con `external_ref` obligatorio (idempotente en `done`). */
export function adminMarkRefundDone(
  deps: AdminDeps,
  port: RefundDecisionPort<PoolClient>,
  raw: unknown,
): Promise<ActionResult<RefundDecisionDTO>> {
  return runAdminMutation(deps, raw, {
    action: "admin.refund.mark_done",
    entityType: "refund",
    invalidate: null,
    schema: markDoneSchema,
    mutate: async (client, input, actor) => {
      enforceActionRateLimit(deps, {
        key: `admin:refund-approve:${actor.userId}`,
        limit: REFUND_DECISION_LIMIT,
        windowMs: REFUND_DECISION_WINDOW_MS,
      });
      const ip = sanitizeIp(await deps.getIp());
      const result = await port.markDone(client, {
        refundId: input.refundId,
        adminUserId: actor.userId,
        externalRef: input.externalRef,
        ip,
        correlationId: actor.correlationId ?? null,
      });
      return {
        entityId: result.refundId,
        before: null,
        after: { status: "done", alreadyDone: result.alreadyDone },
        data: { id: result.refundId, status: "done" },
      };
    },
  });
}

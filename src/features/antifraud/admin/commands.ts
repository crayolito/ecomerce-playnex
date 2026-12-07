import "server-only";
import { z } from "zod";
import type { PoolClient } from "pg";
import {
  FRAUD_REASON_REQUIRED,
  FRAUD_SETTINGS_INVALID,
} from "../../../lib/errors/codes";
import { BusinessError } from "../../../lib/errors/problem";
import type { AdminDeps, ActionResult } from "../../admin/data/admin-mutation";
import { runAdminMutation, runAdminRead } from "../../admin/data/admin-mutation";
import { approveHold } from "../application/approve-hold";
import { rejectHold } from "../application/reject-hold";
import {
  fraudSettingsInputSchema,
  readFraudSettings,
  writeFraudSettings,
  type FraudSettingsRow,
} from "./settings";

const orderIdSchema = z.string().uuid();

export const approveHoldInputSchema = z.object({
  orderId: orderIdSchema,
});

export const rejectHoldInputSchema = z.object({
  orderId: orderIdSchema,
  reason: z.string().trim().min(3).max(500),
});

export type ReviewQueueRow = {
  orderId: string;
  publicCode: string;
  currency: string;
  total: string;
  outcome: "demora" | "retencion" | null;
  kind: "assessment" | "assessment_failed";
  score: number | null;
  signalCodes: string[];
  amountBob: string | null;
  decidedAt: string;
};

/** Cola de revisión (delay | hold | assessment_failed), sin PII del comprador. */
export async function listReviewQueue(
  db: { query: PoolClient["query"] },
): Promise<ReviewQueueRow[]> {
  const result = await db.query<ReviewQueueRow>(
    `SELECT o.id AS "orderId",
            o.public_code AS "publicCode",
            o.currency::text AS currency,
            o.total::text AS total,
            d.outcome,
            d.kind,
            d.score,
            d.signal_codes AS "signalCodes",
            d.amount_bob::text AS "amountBob",
            d.created_at::text AS "decidedAt"
     FROM fraud_decisions d
     JOIN orders o ON o.id = d.order_id
     WHERE d.kind IN ('assessment', 'assessment_failed')
       AND (d.outcome IN ('demora', 'retencion') OR d.kind = 'assessment_failed')
       AND NOT EXISTS (
         SELECT 1 FROM fraud_decisions r
         WHERE r.order_id = d.order_id
           AND r.kind IN ('approved', 'rejected', 'delay_released')
       )
       AND NOT EXISTS (
         SELECT 1 FROM jobs j
         WHERE j.dedup_key = 'order.release:' || d.order_id::text
       )
     ORDER BY d.created_at ASC
     LIMIT 100`,
  );
  return result.rows;
}

export type FraudAdminCommands = {
  readSettings(): Promise<ActionResult<FraudSettingsRow>>;
  updateSettings(raw: unknown): Promise<ActionResult<FraudSettingsRow>>;
  listQueue(): Promise<ActionResult<ReviewQueueRow[]>>;
  approve(raw: unknown): Promise<ActionResult<{ orderId: string }>>;
  reject(raw: unknown): Promise<
    ActionResult<{ orderId: string; refundId: string; refundDestination: string }>
  >;
};

/**
 * Comandos admin del antifraude. Reusa el orquestador del catálogo:
 * sesión → rol admin → rate limit → validación → TX {mutación + audit_log}.
 */
export function fraudAdminCommands(deps: AdminDeps): FraudAdminCommands {
  return {
    readSettings: () =>
      runAdminRead(deps, "antifraud.settings.read", (db) => readFraudSettings(db)),

    updateSettings: (raw) =>
      runAdminMutation(deps, raw, {
        action: "antifraud.settings.update",
        entityType: "fraud_settings",
        invalidate: null,
        schema: fraudSettingsInputSchema,
        precheck: (value) => {
          const parsed = fraudSettingsInputSchema.safeParse(value);
          if (!parsed.success) throw new BusinessError(FRAUD_SETTINGS_INVALID);
        },
        mutate: async (client, settings, actor) => {
          const out = await writeFraudSettings(client, {
            settings,
            adminUserId: actor.userId,
          });
          return {
            entityId: null,
            before: out.before,
            after: out.after,
            data: out.after,
          };
        },
      }),

    listQueue: () =>
      runAdminRead(deps, "antifraud.queue.read", (db) => listReviewQueue(db)),

    approve: (raw) =>
      runAdminMutation(deps, raw, {
        action: "antifraud.decision.approve",
        entityType: "order",
        invalidate: null,
        schema: approveHoldInputSchema,
        mutate: async (client, input, actor) => {
          const out = await approveHold(client, {
            orderId: input.orderId,
            adminUserId: actor.userId,
          });
          return {
            entityId: input.orderId,
            before: { decision: "hold" },
            after: { decision: "approved", result: out.status },
            data: { orderId: input.orderId },
          };
        },
      }),

    reject: (raw) =>
      runAdminMutation(deps, raw, {
        action: "antifraud.decision.reject",
        entityType: "order",
        invalidate: null,
        schema: rejectHoldInputSchema,
        precheck: (value) => {
          const reason =
            typeof value === "object" && value !== null
              ? (value as { reason?: unknown }).reason
              : undefined;
          if (typeof reason !== "string" || reason.trim().length < 3) {
            throw new BusinessError(FRAUD_REASON_REQUIRED);
          }
        },
        mutate: async (client, input, actor) => {
          const out = await rejectHold(client, {
            orderId: input.orderId,
            adminUserId: actor.userId,
            paymentId: null,
            reason: input.reason,
          });
          return {
            entityId: input.orderId,
            before: { decision: "hold" },
            after: {
              decision: "rejected",
              reason: input.reason,
              refundDestination: out.status === "rejected" ? out.refundDestination : null,
            },
            data: {
              orderId: input.orderId,
              refundId: out.status === "rejected" ? out.refundId : "",
              refundDestination:
                out.status === "rejected" ? out.refundDestination : "",
            },
          };
        },
      }),
  };
}

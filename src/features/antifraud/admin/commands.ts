import "server-only";
import { isIP } from "node:net";
import { z } from "zod";
import {
  FRAUD_LIST_ENTRY_NOT_FOUND,
  FRAUD_REASON_REQUIRED,
  FRAUD_SETTINGS_INVALID,
} from "../../../lib/errors/codes";
import { BusinessError } from "../../../lib/errors/problem";
import type { AdminDeps, ActionResult } from "../../admin/data/admin-mutation";
import {
  AdminValidationError,
  runAdminMutation,
  runAdminRead,
} from "../../admin/data/admin-mutation";
import { approveHold } from "../application/approve-hold";
import { approveTopup } from "../application/approve-topup";
import { rejectHold } from "../application/reject-hold";
import { rejectTopup } from "../application/reject-topup";
import {
  deleteBlockedDomain,
  deleteBlockedIp,
  insertBlockedDomain,
  insertBlockedIp,
  listBlockedDomains,
  listBlockedIps,
  type BlockedDomainRow,
  type BlockedIpRow,
} from "../data/blocked-lists";
import {
  listReviewQueue,
  listReviewQueuePage,
  listTopupReviewQueuePage,
} from "../data/review-queue";
import type {
  ReviewQueueRow,
  TopupReviewQueuePage,
} from "./dto";
import {
  decodeQueueCursor,
  fraudQueuePageInputSchema,
  type FraudQueuePageInput,
  type QueueCursor,
} from "./pagination";
import {
  fraudSettingsInputSchema,
  readFraudSettings,
  writeFraudSettings,
  type FraudSettingsRow,
} from "./settings";

export type { ReviewQueueRow } from "./dto";
export { listReviewQueue };

const orderIdSchema = z.string().uuid();

export const approveHoldInputSchema = z.object({
  orderId: orderIdSchema,
});

export const rejectHoldInputSchema = z.object({
  orderId: orderIdSchema,
  reason: z.string().trim().min(3).max(500),
});

export const approveTopupInputSchema = z
  .object({
    topupId: z.string().uuid(),
  })
  .strict();

export const rejectTopupInputSchema = z
  .object({
    topupId: z.string().uuid(),
    reason: z.string().trim().min(3).max(500),
  })
  .strict();

const ipAddressSchema = z
  .string()
  .trim()
  .refine((value) => isIP(value) !== 0, { message: "ip" });

/** Dominio normalizado a minúsculas; `citext` mantiene la comparación sin distinguir caja. */
const domainSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(4)
  .max(253)
  .regex(
    /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/,
    { message: "domain" },
  );

const listReasonSchema = z.string().trim().max(300).nullish();

export const blockedIpInputSchema = z.object({
  ip: ipAddressSchema,
  reason: listReasonSchema,
});

export const blockedIpRemoveSchema = z.object({ ip: ipAddressSchema });

export const blockedDomainInputSchema = z.object({
  domain: domainSchema,
  reason: listReasonSchema,
});

export const blockedDomainRemoveSchema = z.object({ domain: domainSchema });

export type BlockedListsSnapshot = {
  ips: BlockedIpRow[];
  domains: BlockedDomainRow[];
};

function queueValidationFields(error: z.ZodError): Record<string, string[]> {
  const fields: Record<string, string[]> = {};
  for (const issue of error.issues) {
    const key = issue.path.length > 0 ? issue.path.join(".") : "_";
    (fields[key] ??= []).push(issue.code);
  }
  return fields;
}

function parseQueueInput(raw: unknown): FraudQueuePageInput {
  const parsed = fraudQueuePageInputSchema.safeParse(raw ?? {});
  if (!parsed.success) {
    throw new AdminValidationError(queueValidationFields(parsed.error));
  }
  return parsed.data;
}

function parseQueueCursor(input: FraudQueuePageInput): QueueCursor | null {
  if (!input.cursor) return null;
  const cursor = decodeQueueCursor(input.cursor);
  if (!cursor) {
    throw new AdminValidationError({ cursor: ["invalid"] });
  }
  return cursor;
}

export type FraudAdminCommands = {
  readSettings(): Promise<ActionResult<FraudSettingsRow>>;
  updateSettings(raw: unknown): Promise<ActionResult<FraudSettingsRow>>;
  listQueue(): Promise<ActionResult<ReviewQueueRow[]>>;
  listQueuePage(raw?: unknown): Promise<ActionResult<{ items: ReviewQueueRow[]; nextCursor: string | null }>>;
  approve(raw: unknown): Promise<ActionResult<{ orderId: string }>>;
  reject(raw: unknown): Promise<
    ActionResult<{ orderId: string; refundId: string; refundDestination: string }>
  >;
  listTopupQueue(raw?: unknown): Promise<ActionResult<TopupReviewQueuePage>>;
  approveTopup(raw: unknown): Promise<ActionResult<{ topupId: string; status: string }>>;
  rejectTopup(raw: unknown): Promise<ActionResult<{ topupId: string; status: string }>>;
  listBlockedLists(): Promise<ActionResult<BlockedListsSnapshot>>;
  addBlockedIp(raw: unknown): Promise<ActionResult<BlockedIpRow>>;
  removeBlockedIp(raw: unknown): Promise<ActionResult<{ removed: true }>>;
  addBlockedDomain(raw: unknown): Promise<ActionResult<BlockedDomainRow>>;
  removeBlockedDomain(raw: unknown): Promise<ActionResult<{ removed: true }>>;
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

    listQueuePage: (raw) =>
      runAdminRead(deps, "antifraud.queue.read", async (db) => {
        const input = parseQueueInput(raw);
        return listReviewQueuePage(db, {
          limit: input.limit,
          cursor: parseQueueCursor(input),
        });
      }),

    listTopupQueue: (raw) =>
      runAdminRead(deps, "antifraud.queue.topup.read", async (db) => {
        const input = parseQueueInput(raw);
        return listTopupReviewQueuePage(db, {
          limit: input.limit,
          cursor: parseQueueCursor(input),
        });
      }),

    approveTopup: (raw) =>
      runAdminMutation(deps, raw, {
        action: "antifraud.topup.approve",
        entityType: "wallet_topup",
        invalidate: null,
        schema: approveTopupInputSchema,
        mutate: async (client, input, actor) => {
          const out = await approveTopup(client, {
            topupId: input.topupId,
            adminUserId: actor.userId,
          });
          return {
            entityId: out.topupId,
            before: { status: out.previousStatus },
            after: {
              status: out.status,
              amountBob: out.amountBob,
              amountUsd: out.amountUsd,
            },
            data: { topupId: out.topupId, status: out.status },
          };
        },
      }),

    rejectTopup: (raw) =>
      runAdminMutation(deps, raw, {
        action: "antifraud.topup.reject",
        entityType: "wallet_topup",
        invalidate: null,
        schema: rejectTopupInputSchema,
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
          const out = await rejectTopup(client, {
            topupId: input.topupId,
            adminUserId: actor.userId,
            reason: input.reason,
          });
          return {
            entityId: out.topupId,
            before: { status: out.previousStatus },
            after: {
              status: out.status,
              ...(out.status === "rejected" ? { reason: input.reason } : {}),
            },
            data: { topupId: out.topupId, status: out.status },
          };
        },
      }),

    listBlockedLists: () =>
      runAdminRead(deps, "antifraud.lists.read", async (db) => ({
        ips: await listBlockedIps(db),
        domains: await listBlockedDomains(db),
      })),

    addBlockedIp: (raw) =>
      runAdminMutation(deps, raw, {
        action: "antifraud.blocked_ip.add",
        entityType: "antifraud_blocked_ips",
        invalidate: null,
        schema: blockedIpInputSchema,
        mutate: async (client, input, actor) => {
          const row = await insertBlockedIp(client, {
            ip: input.ip,
            reason: input.reason ?? null,
            createdBy: actor.userId,
          });
          return {
            entityId: row.id,
            before: null,
            after: { ip: row.ip, reason: row.reason },
            data: row,
          };
        },
      }),

    removeBlockedIp: (raw) =>
      runAdminMutation(deps, raw, {
        action: "antifraud.blocked_ip.remove",
        entityType: "antifraud_blocked_ips",
        invalidate: null,
        schema: blockedIpRemoveSchema,
        mutate: async (client, input) => {
          const row = await deleteBlockedIp(client, input.ip);
          if (!row) throw new BusinessError(FRAUD_LIST_ENTRY_NOT_FOUND);
          return {
            entityId: row.id,
            before: { ip: row.ip, reason: row.reason },
            after: null,
            data: { removed: true as const },
          };
        },
      }),

    addBlockedDomain: (raw) =>
      runAdminMutation(deps, raw, {
        action: "antifraud.blocked_domain.add",
        entityType: "antifraud_blocked_domains",
        invalidate: null,
        schema: blockedDomainInputSchema,
        mutate: async (client, input, actor) => {
          const row = await insertBlockedDomain(client, {
            domain: input.domain,
            reason: input.reason ?? null,
            createdBy: actor.userId,
          });
          return {
            entityId: row.id,
            before: null,
            after: { domain: row.domain, reason: row.reason },
            data: row,
          };
        },
      }),

    removeBlockedDomain: (raw) =>
      runAdminMutation(deps, raw, {
        action: "antifraud.blocked_domain.remove",
        entityType: "antifraud_blocked_domains",
        invalidate: null,
        schema: blockedDomainRemoveSchema,
        mutate: async (client, input) => {
          const row = await deleteBlockedDomain(client, input.domain);
          if (!row) throw new BusinessError(FRAUD_LIST_ENTRY_NOT_FOUND);
          return {
            entityId: row.id,
            before: { domain: row.domain, reason: row.reason },
            after: null,
            data: { removed: true as const },
          };
        },
      }),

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
            correlationId: actor.correlationId ?? null,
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

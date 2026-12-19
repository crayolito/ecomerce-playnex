import type { PoolClient } from "pg";
import { z } from "zod";
import {
  LATE_PAYMENT_ALREADY_RESOLVED,
  RESOURCE_NOT_FOUND,
} from "../../../lib/errors/codes";
import { BusinessError } from "../../../lib/errors/problem";
import { consoleSecuritySink } from "../../../lib/log/security-event";
import { checkRateLimit } from "../../../lib/rate-limit/memory-rate-limit";
import {
  AdminValidationError,
  RateLimitedError,
  runAdminMutation,
  runAdminRead,
  sanitizeIp,
  type ActionResult,
  type AdminDeps,
} from "../data/admin-mutation";
import {
  countLatePayments,
  readLatePayments,
  type LatePaymentCursor,
} from "../data/late-payments";

/** 60/h por admin, ADEMÁS del techo global de `runAdminMutation`. */
export const LATE_PAYMENT_RESOLVE_LIMIT = 60;
export const LATE_PAYMENT_RESOLVE_WINDOW_MS = 60 * 60 * 1000;

/** Allowlist exacta del contrato: sin payload crudo, email, IP ni datos de entrega. */
export type LatePaymentQueueItemDTO = {
  id: string;
  paymentId: string;
  orderId: string;
  publicCode: string;
  methodCode: string;
  amountExpected: string;
  amountReceived: string;
  currency: string;
  orderStatus: string;
  orderExpiresAt: string | null;
  reason: string;
  source: string;
  correlationId: string;
  createdAt: string;
};

export type LatePaymentsDTO = {
  items: LatePaymentQueueItemDTO[];
  nextCursor: string | null;
  total: number;
};

export type ResolveLatePaymentDTO = {
  lateConfirmationId: string;
  status: string;
};

export type LatePaymentResolution =
  | "fulfilled_manually"
  | "refunded_externally"
  | "discarded";

const listInputSchema = z.strictObject({
  cursor: z.string().max(200).optional(),
  limit: z.number().int().min(1).max(50).default(20),
});

const resolveInputSchema = z.strictObject({
  lateConfirmationId: z.uuid(),
  resolution: z.enum(["fulfilled_manually", "refunded_externally", "discarded"]),
  reason: z.string().optional(),
});

async function defaultEnterRequestScope(): Promise<void> {
  const { connection } = await import("next/server");
  await connection();
}

function encodeCursor(cursor: LatePaymentCursor): string {
  return `${cursor.createdAt}|${cursor.id}`;
}

function decodeCursor(raw: string): LatePaymentCursor {
  const [createdAt, id] = raw.split("|");
  if (
    !createdAt ||
    !id ||
    Number.isNaN(Date.parse(createdAt)) ||
    !z.uuid().safeParse(id).success
  ) {
    throw new AdminValidationError({ cursor: ["invalid"] });
  }
  return { createdAt, id };
}

function toItem(row: LatePaymentQueueItemDTO): LatePaymentQueueItemDTO {
  return {
    id: row.id,
    paymentId: row.paymentId,
    orderId: row.orderId,
    publicCode: row.publicCode,
    methodCode: row.methodCode,
    amountExpected: row.amountExpected,
    amountReceived: row.amountReceived,
    currency: row.currency,
    orderStatus: row.orderStatus,
    orderExpiresAt: row.orderExpiresAt,
    reason: row.reason,
    source: row.source,
    correlationId: row.correlationId,
    createdAt: row.createdAt,
  };
}

export async function listLatePayments(
  deps: AdminDeps & { enterRequestScope?: () => Promise<void> },
  input: { cursor?: string; limit?: number } = {},
): Promise<ActionResult<LatePaymentsDTO>> {
  await (deps.enterRequestScope ?? defaultEnterRequestScope)();
  return runAdminRead(deps, "payments.late.list", async (db) => {
    const parsed = listInputSchema.safeParse(input);
    if (!parsed.success) {
      const fields: Record<string, string[]> = {};
      for (const issue of parsed.error.issues) {
        const key = issue.path.length > 0 ? issue.path.join(".") : "_";
        (fields[key] ??= []).push(issue.code);
      }
      throw new AdminValidationError(fields);
    }
    const cursor = parsed.data.cursor
      ? decodeCursor(parsed.data.cursor)
      : undefined;
    const page = await readLatePayments(db, {
      cursor,
      limit: parsed.data.limit,
    });
    return {
      items: page.items.map(toItem),
      nextCursor: page.nextCursor ? encodeCursor(page.nextCursor) : null,
      total: await countLatePayments(db),
    };
  });
}

export function resolveLatePayment(
  deps: AdminDeps,
  raw: unknown,
): Promise<ActionResult<ResolveLatePaymentDTO>> {
  return runAdminMutation(deps, raw, {
    action: "admin.late_payment.resolve",
    entityType: "payment_late_confirmation",
    invalidate: null,
    schema: resolveInputSchema,
    mutate: async (client, input, actor) => {
      const ip = sanitizeIp(await deps.getIp());
      const now = (deps.clock?.now() ?? new Date()).toISOString();

      const limited = checkRateLimit({
        key: `admin:late-payment-resolve:${actor.userId}`,
        limit: LATE_PAYMENT_RESOLVE_LIMIT,
        windowMs: LATE_PAYMENT_RESOLVE_WINDOW_MS,
        clock: deps.clock,
      });
      if (!limited.allowed) {
        (deps.securitySink ?? consoleSecuritySink)({
          event: "rate_limited",
          action: "admin.late_payment.resolve",
          userId: actor.userId,
          ip,
          at: now,
        });
        throw new RateLimitedError(limited.retryAfterSec);
      }

      const trimmed = input.reason?.trim() ?? "";
      if (input.resolution === "discarded" && trimmed.length === 0) {
        throw new AdminValidationError({ reason: ["required"] });
      }
      if (trimmed.length > 300) {
        throw new AdminValidationError({ reason: ["too_big"] });
      }
      const note = trimmed.length > 0 ? trimmed : null;

      const resolved = await resolveLatePaymentTx(client, {
        lateConfirmationId: input.lateConfirmationId,
        resolution: input.resolution,
        note,
        actorUserId: actor.userId,
        ip,
        now,
      });

      return {
        entityId: resolved.id,
        before: { status: "open" },
        after: { status: resolved.status },
        data: { lateConfirmationId: resolved.id, status: resolved.status },
      };
    },
  });
}

const RESOLUTION_STATUS: Record<LatePaymentResolution, string> = {
  fulfilled_manually: "resolved_fulfilled_manually",
  refunded_externally: "resolved_refunded_externally",
  discarded: "resolved_discarded",
};

/**
 * Transición terminal del caso: solo actualiza el caso + audit de Pagos en la
 * TX del caller. Nunca toca pedidos, pagos, stock, wallets, jobs ni refunds.
 */
async function resolveLatePaymentTx(
  client: PoolClient,
  input: {
    lateConfirmationId: string;
    resolution: LatePaymentResolution;
    note: string | null;
    actorUserId: string;
    ip: string | null;
    now: string;
  },
): Promise<{ id: string; status: string }> {
  const existing = await client.query<{
    id: string;
    status: string;
    correlation_id: string;
  }>(
    `SELECT id::text AS id, status, correlation_id
       FROM payment_late_confirmations
      WHERE id = $1
      FOR UPDATE`,
    [input.lateConfirmationId],
  );
  const row = existing.rows[0];
  if (!row) throw new BusinessError(RESOURCE_NOT_FOUND);
  if (row.status !== "open") {
    throw new BusinessError(LATE_PAYMENT_ALREADY_RESOLVED);
  }

  const nextStatus = RESOLUTION_STATUS[input.resolution];
  const updated = await client.query<{ id: string }>(
    `UPDATE payment_late_confirmations
        SET status = $2,
            resolved_by = $3,
            resolved_at = $4::timestamptz,
            resolution_note = $5
      WHERE id = $1 AND status = 'open'
      RETURNING id::text AS id`,
    [row.id, nextStatus, input.actorUserId, input.now, input.note],
  );
  if (!updated.rows[0]) {
    throw new BusinessError(LATE_PAYMENT_ALREADY_RESOLVED);
  }

  const after: Record<string, unknown> = { status: nextStatus };
  if (input.note) after.reason = input.note;
  await client.query(
    `INSERT INTO audit_log (
       actor_type, actor_user_id, action, entity_type, entity_id,
       before, after, ip, correlation_id
     ) VALUES (
       'user', $1, 'payments.late_confirmation.resolved',
       'payment_late_confirmation', $2, $3::jsonb, $4::jsonb, $5, $6
     )`,
    [
      input.actorUserId,
      row.id,
      JSON.stringify({ status: "open" }),
      JSON.stringify(after),
      input.ip,
      row.correlation_id,
    ],
  );

  return { id: row.id, status: nextStatus };
}

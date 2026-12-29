import "server-only";
import type { PoolClient } from "pg";
import {
  FORBIDDEN,
  ORDER_NOT_FOUND,
  REFUND_ACTION_NOT_ALLOWED,
  REFUND_ALREADY_DONE,
  REFUND_ALREADY_PROCESSED,
  REFUND_REQUEST_INVALID,
  VALIDATION_FAILED,
} from "../../../lib/errors/codes";
import { BusinessError } from "../../../lib/errors/problem";
import {
  loadRefundableLines,
  refundUsdFor,
  resolveRefundAmountUsd,
  type RefundableLine } from "./refund-lines";
import { enqueueRefundStateJob } from "./refund-notification";
import { RefundProrationError } from "./refund-proration";
import { resolveRefundDestination } from "./refund-policy";
import { fromCents, toCents } from "./refund-state";

export type CreateRefundResult = {
  refundId: string;
  destination: "wallet" | "original_method";
  amountBob: string;
  amountUsd: string;
  status: "requested" | "done";
};

/**
 * AC-R-22: reembolso automático de Antifraude (`rejectHold`), POR ÍTEM.
 *
 * Firma intacta (AC-R-20). Con lock `orders → refunds` reutiliza la fila del
 * ítem si ya existe (`requested` → `done` + ledger de usuario; `approved` →
 * `done` sin ledger; `done` → no-op) o inserta una fila `done` por ítem.
 * Exento del tope por solicitud (DECISIÓN DEV 4). No abre ni cierra TX.
 */
export async function createRefund(
  db: PoolClient,
  input: {
    orderId: string;
    paymentId: string;
    requestedBy: string | null;
    correlationId?: string | null;
  },
): Promise<CreateRefundResult> {
  const orderRes = await db.query<{
    id: string;
    user_id: string | null;
    currency: "BOB" | "USD";
    fx_rate_to_bob: string;
    total: string;
    status: string;
    guest_email: string | null;
    user_email: string | null;
    public_code: string;
  }>(
    `SELECT o.id, o.user_id, o.currency, o.status,
            o.fx_rate_to_bob::text AS fx_rate_to_bob,
            o.total::text AS total,
            o.guest_email, o.public_code, u.email AS user_email
     FROM orders o
     LEFT JOIN users u ON u.id = o.user_id
     WHERE o.id = $1
     FOR UPDATE OF o`,
    [input.orderId],
  );
  const order = orderRes.rows[0];
  if (!order) throw new BusinessError(ORDER_NOT_FOUND);
  if (order.status !== "paid" && order.status !== "cancelled") {
    throw new BusinessError(VALIDATION_FAILED);
  }

  const paymentRes = await db.query<{ id: string; amount_bob: string }>(
    `SELECT id, amount_bob::text AS amount_bob
     FROM payments WHERE id = $1 AND order_id = $2`,
    [input.paymentId, order.id],
  );
  const payment = paymentRes.rows[0];
  if (!payment) throw new BusinessError(VALIDATION_FAILED);

  const pricing = {
    currency: order.currency,
    fxRateToBob: order.fx_rate_to_bob,
    paidBob: payment.amount_bob,
    orderTotal: order.total,
  };
  let lines: RefundableLine[];
  try {
    lines = await loadRefundableLines(db, { ...pricing, orderId: order.id });
  } catch (err) {
    if (err instanceof RefundProrationError) {
      throw new BusinessError(VALIDATION_FAILED);
    }
    throw err;
  }
  if (lines.length === 0) throw new BusinessError(VALIDATION_FAILED);

  // Lock #2: refunds de los ítems del pedido.
  const existingRes = await db.query<{
    id: string;
    status: string;
    order_item_id: string;
    amount_bob: string;
  }>(
    `SELECT id, status, order_item_id, amount_bob::text AS amount_bob
     FROM refunds
     WHERE order_item_id = ANY($1::uuid[])
       AND status IN ('requested', 'approved', 'done')
     FOR UPDATE`,
    [lines.map((line) => line.itemId)],
  );
  const existingByItem = new Map(
    existingRes.rows.map((row) => [row.order_item_id, row]),
  );

  const destination = resolveRefundDestination(order.user_id);
  const to = order.user_email ?? order.guest_email;
  let totalCents = BigInt(0);
  let totalUsdCents = BigInt(0);
  let lastRefundId: string | null = null;
  let anyPending = false;

  for (const line of lines) {
    const amountUsd = refundUsdFor(pricing, line, line.amountBob);
    const existing = existingByItem.get(line.itemId);
    // Rows closed before 0053 keep NULL; the converted value only feeds the total.
    const rowUsd = existing ? await resolveRefundAmountUsd(db, existing.id) : amountUsd;
    totalUsdCents += toCents(rowUsd);

    if (existing?.status === "done") {
      totalCents += toCents(existing.amount_bob);
      lastRefundId = existing.id;
      continue;
    }

    if (existing) {
      const updated = await db.query(
        `UPDATE refunds
         SET status = 'done',
             processed_by = COALESCE(processed_by, $2, requested_by, approved_by),
             processed_at = now(),
             amount_usd = $3::numeric,
             updated_at = now()
         WHERE id = $1 AND status IN ('requested', 'approved')
         RETURNING id`,
        [existing.id, input.requestedBy, rowUsd],
      );
      if ((updated.rowCount ?? 0) > 0) {
        if (existing.status === "requested" && order.user_id) {
          await db.query(
            `INSERT INTO wallets (user_id, balance_usd) VALUES ($1, 0)
             ON CONFLICT (user_id) DO NOTHING`,
            [order.user_id],
          );
          await insertRefundCredit(db, {
            userId: order.user_id,
            amountUsd: rowUsd,
            refundId: existing.id,
            orderId: order.id,
            paymentId: input.paymentId,
          });
        }
        await insertDoneAudit(db, {
          refundId: existing.id,
          before: existing.status,
          correlationId: input.correlationId ?? null,
        });
        if (to) {
          await enqueueRefundStateJob(db, {
            refundId: existing.id,
            status: "done",
            to,
            orderCode: order.public_code,
          });
        }
      }
      totalCents += toCents(existing.amount_bob);
      lastRefundId = existing.id;
      continue;
    }

    if (destination === "wallet") {
      if (!order.user_id || !input.requestedBy) {
        throw new BusinessError(VALIDATION_FAILED);
      }
      await db.query(
        `INSERT INTO wallets (user_id, balance_usd) VALUES ($1, 0)
         ON CONFLICT (user_id) DO NOTHING`,
        [order.user_id],
      );
      const inserted = await db.query<{ id: string }>(
        `INSERT INTO refunds (
           order_id, payment_id, order_item_id, amount_bob, destination,
           status, requested_by, processed_by, processed_at, amount_usd
         ) VALUES ($1, $2, $3, $4::numeric, 'wallet', 'done', $5, $5, now(), $6::numeric)
         RETURNING id`,
        [order.id, input.paymentId, line.itemId, line.amountBob, input.requestedBy, amountUsd],
      );
      const refundId = inserted.rows[0].id;
      await insertRefundCredit(db, {
        userId: order.user_id,
        amountUsd,
        refundId,
        orderId: order.id,
        paymentId: input.paymentId,
      });
      await insertDoneAudit(db, {
        refundId,
        before: null,
        correlationId: input.correlationId ?? null,
      });
      if (to) {
        await enqueueRefundStateJob(db, { refundId, status: "done", to, orderCode: order.public_code });
      }
      totalCents += toCents(line.amountBob);
      lastRefundId = refundId;
      continue;
    }

    // Invitado: devolución manual coordinada por el admin.
    if (input.requestedBy) {
      const inserted = await db.query<{ id: string }>(
        `INSERT INTO refunds (
           order_id, payment_id, order_item_id, amount_bob, destination,
           status, requested_by, processed_by, processed_at, amount_usd
         ) VALUES ($1, $2, $3, $4::numeric, 'original_method', 'done', $5, $5, now(), $6::numeric)
         RETURNING id`,
        [order.id, input.paymentId, line.itemId, line.amountBob, input.requestedBy, amountUsd],
      );
      const refundId = inserted.rows[0].id;
      await insertDoneAudit(db, {
        refundId,
        before: null,
        correlationId: input.correlationId ?? null,
      });
      if (to) {
        await enqueueRefundStateJob(db, { refundId, status: "done", to, orderCode: order.public_code });
      }
      totalCents += toCents(line.amountBob);
      lastRefundId = refundId;
      continue;
    }
    const inserted = await db.query<{ id: string }>(
      `INSERT INTO refunds (
         order_id, payment_id, order_item_id, amount_bob, destination,
         status, requested_by, amount_usd
       ) VALUES ($1, $2, $3, $4::numeric, 'original_method', 'requested', NULL, $5::numeric)
       RETURNING id`,
      [order.id, input.paymentId, line.itemId, line.amountBob, amountUsd],
    );
    const refundId = inserted.rows[0].id;
    if (to) {
      await enqueueRefundStateJob(db, { refundId, status: "requested", to, orderCode: order.public_code });
    }
    totalCents += toCents(line.amountBob);
    lastRefundId = refundId;
    anyPending = true;
  }

  if (!lastRefundId) throw new BusinessError(VALIDATION_FAILED);

  return {
    refundId: lastRefundId,
    destination,
    amountBob: fromCents(totalCents),
    amountUsd: fromCents(totalUsdCents),
    status: anyPending ? "requested" : "done",
  };
}

async function insertRefundCredit(
  db: PoolClient,
  input: {
    userId: string;
    amountUsd: string;
    refundId: string;
    orderId: string;
    paymentId: string;
  },
): Promise<void> {
  await db.query(
    `INSERT INTO wallet_ledger (
       user_id, entry_type, amount_usd, refund_id, order_id, payment_id, idempotency_key
     ) VALUES ($1, 'refund_credit', $2::numeric, $3, $4, $5, $6)`,
    [
      input.userId,
      input.amountUsd,
      input.refundId,
      input.orderId,
      input.paymentId,
      `refund:${input.refundId}`,
    ],
  );
}

async function insertDoneAudit(
  db: PoolClient,
  input: { refundId: string; before: string | null; correlationId?: string | null },
): Promise<void> {
  const correlationId =
    typeof input.correlationId === "string" ? input.correlationId.trim() || null : null;
  await db.query(
    `INSERT INTO audit_log (actor_type, action, entity_type, entity_id, before, after, correlation_id)
     VALUES ('system', 'refund.done', 'refund', $1, $2::jsonb, $3::jsonb, $4)`,
    [
      input.refundId,
      input.before ? JSON.stringify({ status: input.before }) : null,
      JSON.stringify({ status: "done" }),
      correlationId,
    ],
  );
}

export type CompleteItemRefundToWalletInput = {
  order: {
    id: string;
    user_id: string;
    currency: "BOB" | "USD";
    fx_rate_to_bob: string;
    public_code: string;
    user_email: string | null;
    guest_email: string | null;
  };
  orderItemId: string;
  existingRefund: {
    id: string;
    payment_id: string;
    amount_bob: string;
    status: "requested" | "approved";
  } | null;
  actorUserId: string;
};

export type CompleteItemRefundToWalletResult = {
  refundId: string;
  amountBob: string;
  amountUsd: string;
  paymentId: string;
};

/**
 * S9: cierra un reembolso de ítem `done` a billetera reutilizando la misma
 * contabilidad que `createRefund`/`approveRefundRequest` (ledger + trigger +
 * notificación). El llamador ya bloqueó `orders → order_items → refunds` y
 * validó que el ítem es una falla de proveedor de un cliente registrado.
 *
 * Si existe una fila activa (`requested`/`approved`) la reutiliza; si no,
 * crea una fila `done` con el monto prorrateado de la línea pagada. El
 * `ON CONFLICT` del ledger evita un segundo crédito si se reintenta.
 */
export async function completeItemRefundToWallet(
  db: PoolClient,
  input: CompleteItemRefundToWalletInput,
): Promise<CompleteItemRefundToWalletResult> {
  const userId = input.order.user_id;
  if (!userId) throw new BusinessError(REFUND_ACTION_NOT_ALLOWED);
  const to = input.order.user_email ?? input.order.guest_email;
  if (!to) throw new BusinessError(REFUND_REQUEST_INVALID);

  let refundId: string;
  let amountBob: string;
  let amountUsd: string;
  let paymentId: string;

  if (input.existingRefund) {
    const existing = input.existingRefund;
    amountUsd = await resolveRefundAmountUsd(db, existing.id);
    const updated = await db.query<{ id: string }>(
      `UPDATE refunds
       SET status = 'done',
           destination = 'wallet',
           approved_by = COALESCE(approved_by, $2),
           approved_at = COALESCE(approved_at, now()),
           processed_by = $2,
           processed_at = now(),
           amount_usd = $3::numeric,
           updated_at = now()
       WHERE id = $1 AND status IN ('requested', 'approved')
       RETURNING id`,
      [existing.id, input.actorUserId, amountUsd],
    );
    if ((updated.rowCount ?? 0) === 0) {
      throw new BusinessError(REFUND_ALREADY_PROCESSED);
    }
    refundId = existing.id;
    amountBob = existing.amount_bob;
    paymentId = existing.payment_id;
  } else {
    const paymentRes = await db.query<{ id: string; amount_bob: string; total: string }>(
      `SELECT p.id, p.amount_bob::text AS amount_bob, o.total::text AS total
       FROM payments p
       JOIN orders o ON o.id = p.order_id
       WHERE p.order_id = $1 AND p.status = 'confirmed'
       ORDER BY p.created_at ASC, p.id ASC
       LIMIT 1`,
      [input.order.id],
    );
    const payment = paymentRes.rows[0];
    if (!payment) throw new BusinessError(VALIDATION_FAILED);

    const pricing = {
      currency: input.order.currency,
      fxRateToBob: input.order.fx_rate_to_bob,
      paidBob: payment.amount_bob,
      orderTotal: payment.total,
    };
    let lines: RefundableLine[];
    try {
      lines = await loadRefundableLines(db, { ...pricing, orderId: input.order.id });
    } catch (err) {
      if (err instanceof RefundProrationError) {
        throw new BusinessError(VALIDATION_FAILED);
      }
      throw err;
    }
    const line = lines.find((row) => row.itemId === input.orderItemId);
    if (!line) throw new BusinessError(VALIDATION_FAILED);

    paymentId = payment.id;
    amountBob = line.amountBob;
    amountUsd = refundUsdFor(pricing, line, amountBob);
    const inserted = await db.query<{ id: string }>(
      `INSERT INTO refunds (
         order_id, payment_id, order_item_id, amount_bob, destination,
         status, requested_by, approved_by, approved_at, processed_by, processed_at, amount_usd
       ) VALUES ($1, $2, $3, $4::numeric, 'wallet', 'done', $5, $5, now(), $5, now(), $6::numeric)
       RETURNING id`,
      [input.order.id, paymentId, input.orderItemId, amountBob, input.actorUserId, amountUsd],
    );
    refundId = inserted.rows[0].id;
  }

  await db.query(
    `INSERT INTO wallets (user_id, balance_usd) VALUES ($1, 0)
     ON CONFLICT (user_id) DO NOTHING`,
    [userId],
  );
  await db.query(
    `INSERT INTO wallet_ledger (
       user_id, entry_type, amount_usd, refund_id, order_id, payment_id, idempotency_key
     ) VALUES ($1, 'refund_credit', $2::numeric, $3, $4, $5, $6)
     ON CONFLICT (idempotency_key) DO NOTHING`,
    [userId, amountUsd, refundId, input.order.id, paymentId, `refund:${refundId}`],
  );
  await enqueueRefundStateJob(db, {
    refundId,
    status: "done",
    to,
    orderCode: input.order.public_code,
  });

  return { refundId, amountBob, amountUsd, paymentId };
}

/** Admin marca "devuelto" (D1 idempotente). Acepta `requested|approved` (AC-R-06b). */
export async function adminMarkRefundDone(
  db: PoolClient,
  input: {
    refundId: string;
    adminUserId: string;
    externalRef: string;
    ip: string | null;
    correlationId?: string | null;
  },
): Promise<{ refundId: string; alreadyDone: boolean }> {
  if (!input.externalRef.trim()) throw new BusinessError(VALIDATION_FAILED);

  const existing = await db.query<{
    id: string;
    status: string;
    destination: string;
    guest_email: string | null;
    user_email: string | null;
    public_code: string;
  }>(
    `SELECT r.id, r.status, r.destination,
            o.guest_email, o.public_code, u.email AS user_email
     FROM refunds r
     JOIN orders o ON o.id = r.order_id
     LEFT JOIN users u ON u.id = o.user_id
     WHERE r.id = $1
     FOR UPDATE OF r`,
    [input.refundId],
  );
  const row = existing.rows[0];
  if (!row) throw new BusinessError(ORDER_NOT_FOUND);
  if (row.destination !== "original_method") throw new BusinessError(FORBIDDEN);
  if (row.status === "done") {
    return { refundId: row.id, alreadyDone: true };
  }
  if (row.status !== "requested" && row.status !== "approved") {
    throw new BusinessError(REFUND_ALREADY_DONE);
  }

  await db.query(
    `UPDATE refunds
     SET status = 'done',
         processed_by = $2,
         processed_at = now(),
         external_ref = $3,
         updated_at = now()
     WHERE id = $1 AND status IN ('requested', 'approved')`,
    [row.id, input.adminUserId, input.externalRef.trim()],
  );

  const correlationId =
    typeof input.correlationId === "string" ? input.correlationId.trim() || null : null;
  await db.query(
    `INSERT INTO audit_log (actor_type, actor_user_id, action, entity_type, entity_id, before, after, ip, correlation_id)
     VALUES ('user', $1, 'payments.refund.mark_done', 'refund', $2, $3::jsonb, $4::jsonb, $5, $6)`,
    [
      input.adminUserId,
      row.id,
      JSON.stringify({ status: row.status }),
      JSON.stringify({ status: "done", externalRef: input.externalRef.trim() }),
      input.ip,
      correlationId,
    ],
  );

  const to = row.user_email ?? row.guest_email;
  if (to) {
    await enqueueRefundStateJob(db, {
      refundId: row.id,
      status: "done",
      to,
      orderCode: row.public_code,
    });
  }

  return { refundId: row.id, alreadyDone: false };
}

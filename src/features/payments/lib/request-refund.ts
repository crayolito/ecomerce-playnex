import "server-only";
import type { PoolClient } from "pg";
import {
  REFUND_EXCEEDS_ITEM_PAID,
  REFUND_ITEM_ALREADY_ACTIVE,
  REFUND_ITEM_NOT_IN_ORDER,
  REFUND_NOT_FOUND,
  REFUND_ORDER_NOT_RELEASED,
  REFUND_REQUEST_INVALID,
  VALIDATION_FAILED,
} from "../../../lib/errors/codes";
import { BusinessError } from "../../../lib/errors/problem";
import type { OrderReleasePort } from "../ports/order-release-port";
import { loadRefundableLines, refundUsdFor, type RefundableLine } from "./refund-lines";
import { enqueueRefundStateJob } from "./refund-notification";
import { RefundProrationError } from "./refund-proration";
import { resolveRefundDestination } from "./refund-policy";
import { fromCents, toCents } from "./refund-state";

export type RequestRefundInput = {
  conversationId: string;
  orderId: string;
  orderItemId: string;
  /** Nota del cliente (≤ 280, sin HTML); null si no hay. */
  reason: string | null;
  /** null = invitado. */
  requestedByUserId: string | null;
  /** Solo invitado, E.164 opcional; nunca se loguea ni se devuelve. */
  guestWhatsapp?: string | null;
};

export type RequestRefundResult =
  | { kind: "requested"; refundId: string }
  | { kind: "rejected"; code: string };

const E164_RE = /^\+[1-9][0-9]{7,14}$/;
const MAX_REASON = 280;
const HTML_RE = /<\/?[a-z][^>]*>/i;

/** `0007` puede no estar aplicada: se detecta por `42703` una sola vez. */
let guestColumnMissing = false;

function isUndefinedColumn(err: unknown): boolean {
  return (
    typeof err === "object" &&
    err !== null &&
    (err as { code?: unknown }).code === "42703"
  );
}

function isUniqueViolation(err: unknown): boolean {
  return (
    typeof err === "object" &&
    err !== null &&
    (err as { code?: unknown }).code === "23505"
  );
}

function normalizeReason(reason: unknown): string | null {
  if (reason === null || reason === undefined) return null;
  if (typeof reason !== "string") throw new BusinessError(REFUND_REQUEST_INVALID);
  const trimmed = reason.trim();
  if (trimmed.length === 0) return null;
  if (trimmed.length > MAX_REASON || HTML_RE.test(trimmed)) {
    throw new BusinessError(REFUND_REQUEST_INVALID);
  }
  return trimmed;
}

function normalizeGuestWhatsapp(
  value: unknown,
  requestedByUserId: string | null,
): string | null {
  if (value === null || value === undefined) return null;
  if (typeof value !== "string" || requestedByUserId !== null) {
    throw new BusinessError(REFUND_REQUEST_INVALID);
  }
  const trimmed = value.trim();
  if (!E164_RE.test(trimmed)) throw new BusinessError(REFUND_REQUEST_INVALID);
  return trimmed;
}

type InsertOutcome =
  | { kind: "inserted"; id: string }
  | { kind: "unique" }
  | { kind: "undefined_column" };

/**
 * `INSERT` con SAVEPOINT: una violación del índice por ítem o una columna
 * ausente abortan el statement, no la TX del llamador.
 */
async function tryInsertRefund(
  db: PoolClient,
  params: Array<string | null>,
  includeGuestColumn: boolean,
): Promise<InsertOutcome> {
  const sql = includeGuestColumn
    ? `INSERT INTO refunds (
         order_id, payment_id, order_item_id, conversation_id, amount_bob,
         destination, status, reason, requested_by, amount_usd, guest_whatsapp
       ) VALUES ($1, $2, $3, $4, $5::numeric, $6, 'requested', $7, $8, $9::numeric, $10)
       RETURNING id`
    : `INSERT INTO refunds (
         order_id, payment_id, order_item_id, conversation_id, amount_bob,
         destination, status, reason, requested_by, amount_usd
       ) VALUES ($1, $2, $3, $4, $5::numeric, $6, 'requested', $7, $8, $9::numeric)
       RETURNING id`;
  await db.query("SAVEPOINT refund_insert");
  try {
    const result = await db.query<{ id: string }>(sql, params);
    await db.query("RELEASE SAVEPOINT refund_insert");
    return { kind: "inserted", id: result.rows[0].id };
  } catch (err) {
    if (isUniqueViolation(err)) {
      await db.query("ROLLBACK TO SAVEPOINT refund_insert");
      return { kind: "unique" };
    }
    if (isUndefinedColumn(err)) {
      await db.query("ROLLBACK TO SAVEPOINT refund_insert");
      return { kind: "undefined_column" };
    }
    throw err;
  }
}

/**
 * AC-R-01..04b / AC-R-08 / AC-R-24: crea UNA solicitud `requested` por ítem.
 * No escribe `wallet_ledger`, no toca `wallets`, no marca `done`.
 * Recibe el `PoolClient` del llamador: no abre ni cierra TX.
 */
export async function requestRefund(
  db: PoolClient,
  input: RequestRefundInput,
  orderRelease: OrderReleasePort,
): Promise<RequestRefundResult> {
  const reason = normalizeReason(input.reason);
  const guestWhatsapp = normalizeGuestWhatsapp(
    input.guestWhatsapp,
    input.requestedByUserId,
  );

  // AC-R-02: idempotencia por conversación + ítem (incluye `done`).
  const existing = await db.query<{ id: string }>(
    `SELECT id FROM refunds
     WHERE conversation_id = $1 AND order_item_id = $2
       AND status IN ('requested', 'approved', 'done')
     LIMIT 1`,
    [input.conversationId, input.orderItemId],
  );
  if (existing.rows[0]) {
    return { kind: "requested", refundId: existing.rows[0].id };
  }

  // AC-R-24: la compuerta antifraude no se salta.
  if (!(await orderRelease.isReleasedForRefund(db, input.orderId))) {
    throw new BusinessError(REFUND_ORDER_NOT_RELEASED);
  }

  // Lock #1 (orden FIJO orders → refunds): serializa solicitudes del pedido.
  const orderRes = await db.query<{
    id: string;
    user_id: string | null;
    currency: "BOB" | "USD";
    status: string;
    fx_rate_to_bob: string;
    total: string;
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
  if (!order) throw new BusinessError(REFUND_NOT_FOUND);
  if (order.status !== "paid" && order.status !== "cancelled") {
    throw new BusinessError(VALIDATION_FAILED);
  }

  const itemRes = await db.query<{ id: string }>(
    `SELECT id FROM order_items WHERE id = $1 AND order_id = $2`,
    [input.orderItemId, input.orderId],
  );
  if (!itemRes.rows[0]) throw new BusinessError(REFUND_ITEM_NOT_IN_ORDER);

  const paymentRes = await db.query<{ id: string; amount_bob: string }>(
    `SELECT id, amount_bob::text AS amount_bob
     FROM payments
     WHERE order_id = $1 AND status = 'confirmed'
     LIMIT 1`,
    [input.orderId],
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
      throw new BusinessError(REFUND_EXCEEDS_ITEM_PAID);
    }
    throw err;
  }
  const line = lines.find((row) => row.itemId === input.orderItemId);
  if (!line) throw new BusinessError(REFUND_ITEM_NOT_IN_ORDER);

  // AC-R-04b: una activa por ítem; misma conversación ya se resolvió arriba.
  const activeRes = await db.query<{ id: string; conversation_id: string | null }>(
    `SELECT id, conversation_id FROM refunds
     WHERE order_item_id = $1 AND status IN ('requested', 'approved')
     LIMIT 1`,
    [input.orderItemId],
  );
  const active = activeRes.rows[0];
  if (active) {
    if (active.conversation_id === input.conversationId) {
      return { kind: "requested", refundId: active.id };
    }
    throw new BusinessError(REFUND_ITEM_ALREADY_ACTIVE);
  }

  // AC-R-08: tope por ítem con el monto ya prorrateado de la línea.
  const activeSumRes = await db.query<{ total: string }>(
    `SELECT COALESCE(SUM(amount_bob), 0)::text AS total
     FROM refunds
     WHERE order_item_id = $1 AND status IN ('requested', 'approved', 'done')`,
    [input.orderItemId],
  );
  const activeSum = activeSumRes.rows[0].total;
  const remainingCents = toCents(line.amountBob) - toCents(activeSum);
  if (remainingCents <= BigInt(0)) {
    throw new BusinessError(REFUND_EXCEEDS_ITEM_PAID);
  }
  const amountBob = fromCents(remainingCents);

  const destination = resolveRefundDestination(order.user_id);
  const to = order.user_email ?? order.guest_email;
  if (!to) throw new BusinessError(REFUND_REQUEST_INVALID);

  const params = [
    order.id,
    payment.id,
    input.orderItemId,
    input.conversationId,
    amountBob,
    destination,
    reason,
    input.requestedByUserId,
    refundUsdFor(pricing, line, amountBob),
  ];
  let outcome = await tryInsertRefund(
    db,
    guestWhatsapp === null ? params : [...params, guestWhatsapp],
    guestWhatsapp !== null && !guestColumnMissing,
  );

  if (outcome.kind === "undefined_column" && guestWhatsapp !== null) {
    if (!guestColumnMissing) {
      guestColumnMissing = true;
      console.warn(
        "refunds.guest_whatsapp ausente (0007 no aplicada): se omite el contacto del invitado",
      );
    }
    outcome = await tryInsertRefund(db, params, false);
  }
  if (outcome.kind === "undefined_column") {
    throw new BusinessError(VALIDATION_FAILED);
  }

  if (outcome.kind === "unique") {
    // Carrera sobre el mismo ítem: re-leer por ítem y aplicar AC-R-02 / AC-R-04b.
    const raced = await db.query<{ id: string; conversation_id: string | null }>(
      `SELECT id, conversation_id FROM refunds
       WHERE order_item_id = $1
         AND status IN ('requested', 'approved', 'done')
       ORDER BY created_at DESC
       LIMIT 1`,
      [input.orderItemId],
    );
    const row = raced.rows[0];
    if (row && row.conversation_id === input.conversationId) {
      return { kind: "requested", refundId: row.id };
    }
    throw new BusinessError(REFUND_ITEM_ALREADY_ACTIVE);
  }

  const refundId = outcome.id;
  await enqueueRefundStateJob(db, {
    refundId,
    status: "requested",
    to,
    orderCode: order.public_code,
  });
  return { kind: "requested", refundId };
}

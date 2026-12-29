import "server-only";
import type { Queryable } from "../../product-detail/lib/price-fx";
import { maskEmail } from "../../../lib/pii/mask-email";
import {
  FRAUD_QUEUE_DEFAULT_LIMIT,
  encodeQueueCursor,
  type QueueCursor,
} from "../admin/pagination";
import type {
  ReviewQueuePage,
  ReviewQueueRow,
  TopupReviewQueuePage,
  TopupReviewQueueRow,
} from "../admin/dto";

type ReviewQueueDbRow = ReviewQueueRow & {
  decisionId: string;
};

type TopupReviewDbRow = Omit<TopupReviewQueueRow, "userEmail"> & {
  userEmail: string;
  userAnonymized: boolean;
};

function toReviewQueueRow(row: ReviewQueueDbRow): ReviewQueueRow {
  return {
    orderId: row.orderId,
    publicCode: row.publicCode,
    currency: row.currency,
    total: row.total,
    outcome: row.outcome,
    kind: row.kind,
    score: row.score,
    signalCodes: row.signalCodes,
    amountBob: row.amountBob,
    decidedAt: row.decidedAt,
  };
}

function toTopupReviewQueueRow(row: TopupReviewDbRow): TopupReviewQueueRow {
  return {
    topupId: row.topupId,
    userId: row.userId,
    userEmail: row.userAnonymized ? maskEmail(row.userEmail) : row.userEmail,
    createdAt: row.createdAt,
    amountBob: row.amountBob,
    amountUsd: row.amountUsd,
    amountUsdtExpected: row.amountUsdtExpected,
    fxRateToBob: row.fxRateToBob,
    status: row.status,
    reviewReason: row.reviewReason,
    createdIp: row.createdIp,
  };
}

const ORDER_QUEUE_SQL = `
  SELECT d.id AS "decisionId",
         o.id AS "orderId",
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
    AND ($1::timestamptz IS NULL OR (d.created_at, d.id) > ($1::timestamptz, $2::uuid))
  ORDER BY d.created_at ASC, d.id ASC
  LIMIT $3
`;

/** Cola de revisión completa (compatibilidad de tests previos; acotada a 100). */
export async function listReviewQueue(
  db: Queryable,
  options: { limit?: number } = {},
): Promise<ReviewQueueRow[]> {
  const limit = Math.min(Math.max(options.limit ?? 100, 1), 100);
  const result = await db.query<ReviewQueueDbRow>(ORDER_QUEUE_SQL, [
    null,
    null,
    limit,
  ]);
  return result.rows.map(toReviewQueueRow);
}

export async function listReviewQueuePage(
  db: Queryable,
  options: { limit?: number; cursor?: QueueCursor | null } = {},
): Promise<ReviewQueuePage> {
  const limit = options.limit ?? FRAUD_QUEUE_DEFAULT_LIMIT;
  const cursor = options.cursor ?? null;
  const result = await db.query<ReviewQueueDbRow>(ORDER_QUEUE_SQL, [
    cursor?.createdAt ?? null,
    cursor?.id ?? null,
    limit + 1,
  ]);
  const hasMore = result.rows.length > limit;
  const pageRows = hasMore ? result.rows.slice(0, limit) : result.rows;
  const last = pageRows[pageRows.length - 1];
  const nextCursor =
    hasMore && last
      ? encodeQueueCursor({ createdAt: last.decidedAt, id: last.decisionId })
      : null;
  return {
    items: pageRows.map(toReviewQueueRow),
    nextCursor,
  };
}

const TOPUP_QUEUE_SQL = `
  SELECT t.id AS "topupId",
         t.user_id AS "userId",
         u.email::text AS "userEmail",
         (u.anonymized_at IS NOT NULL) AS "userAnonymized",
         t.created_at::text AS "createdAt",
         t.amount_bob::text AS "amountBob",
         t.base_usdt::text AS "amountUsd",
         t.amount_usdt_expected::text AS "amountUsdtExpected",
         t.fx_rate_to_bob::text AS "fxRateToBob",
         t.status AS status,
         t.review_reason AS "reviewReason",
         host(t.created_ip) AS "createdIp"
  FROM wallet_topups t
  JOIN users u ON u.id = t.user_id
  WHERE t.status = 'review'
    AND ($1::timestamptz IS NULL OR (t.created_at, t.id) > ($1::timestamptz, $2::uuid))
  ORDER BY t.created_at ASC, t.id ASC
  LIMIT $3
`;

export async function listTopupReviewQueuePage(
  db: Queryable,
  options: { limit?: number; cursor?: QueueCursor | null } = {},
): Promise<TopupReviewQueuePage> {
  const limit = options.limit ?? FRAUD_QUEUE_DEFAULT_LIMIT;
  const cursor = options.cursor ?? null;
  const result = await db.query<TopupReviewDbRow>(TOPUP_QUEUE_SQL, [
    cursor?.createdAt ?? null,
    cursor?.id ?? null,
    limit + 1,
  ]);
  const hasMore = result.rows.length > limit;
  const pageRows = hasMore ? result.rows.slice(0, limit) : result.rows;
  const last = pageRows[pageRows.length - 1];
  const nextCursor =
    hasMore && last
      ? encodeQueueCursor({ createdAt: last.createdAt, id: last.topupId })
      : null;
  return {
    items: pageRows.map(toTopupReviewQueueRow),
    nextCursor,
  };
}
